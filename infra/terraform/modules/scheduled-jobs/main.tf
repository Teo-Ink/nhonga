# Scheduled jobs (ARC-02). The periodic work of the application (settling
# payments the gateway never called back about, archiving stale listings, plan
# reminders, saved-search alerts) runs as ONE task started on a schedule, not
# on a timer inside every api task.
#
# Each schedule starts the api's own image with `node dist/jobs.js <jobs>`:
# same code, configuration and secrets, no HTTP server, exits when done. The
# task definition is named by family, without a revision, so a run always uses
# the revision the last deploy registered.

variable "project" { type = string }
variable "environment" { type = string }
variable "region" { type = string }
variable "cluster_arn" { type = string }
# Family of the api task definition, e.g. nhonga-staging-api.
variable "task_family" { type = string }
variable "container_name" {
  type    = string
  default = "api"
}
variable "execution_role_arn" { type = string }
variable "task_role_arn" { type = string }
variable "subnet_ids" { type = list(string) }
variable "assign_public_ip" {
  type        = bool
  default     = false
  description = "Give tasks a public address, for subnets without a NAT (lean start, OPS-16). Inbound traffic is still only what the security group allows."
}
variable "security_group_id" { type = string }
# Where the jobs log (the api's log group): the "jobs stopped" alarm reads it.
variable "log_group" { type = string }
variable "alarm_topic_arn" { type = string }
# name => { rate = "rate(5 minutes)", jobs = ["checkout-sweep"] }
variable "schedules" {
  type = map(object({
    rate = string
    jobs = list(string)
  }))
}
# The alarm fires when no run has finished for this long. Must be comfortably
# more than the slowest schedule's interval.
variable "silence_alarm_minutes" {
  type    = number
  default = 30
}

data "aws_caller_identity" "current" {}

locals {
  name        = "${var.project}-${var.environment}"
  task_family = "arn:aws:ecs:${var.region}:${data.aws_caller_identity.current.account_id}:task-definition/${var.task_family}"
}

# ── What EventBridge may do: start that one task definition, on that cluster ──
data "aws_iam_policy_document" "events_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "events" {
  name               = "${local.name}-jobs-events"
  assume_role_policy = data.aws_iam_policy_document.events_assume.json
}

data "aws_iam_policy_document" "events_run" {
  statement {
    sid       = "RunTheJobsTask"
    actions   = ["ecs:RunTask"]
    resources = [local.task_family, "${local.task_family}:*"]
    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = [var.cluster_arn]
    }
  }
  statement {
    sid       = "HandTheTaskItsRoles"
    actions   = ["iam:PassRole"]
    resources = [var.execution_role_arn, var.task_role_arn]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "events_run" {
  name   = "run-jobs-task"
  role   = aws_iam_role.events.id
  policy = data.aws_iam_policy_document.events_run.json
}

# ── One rule per schedule ──
resource "aws_cloudwatch_event_rule" "jobs" {
  for_each            = var.schedules
  name                = "${local.name}-jobs-${each.key}"
  description         = "Runs ${join(", ", each.value.jobs)} (${each.value.rate})."
  schedule_expression = each.value.rate
  tags                = { Name = "${local.name}-jobs-${each.key}" }
}

resource "aws_cloudwatch_event_target" "jobs" {
  for_each  = var.schedules
  rule      = aws_cloudwatch_event_rule.jobs[each.key].name
  target_id = "jobs"
  arn       = var.cluster_arn
  role_arn  = aws_iam_role.events.arn

  ecs_target {
    task_definition_arn = local.task_family
    task_count          = 1
    launch_type         = "FARGATE"
    platform_version    = "LATEST"
    network_configuration {
      subnets          = var.subnet_ids
      security_groups  = [var.security_group_id]
      assign_public_ip = var.assign_public_ip
    }
  }

  # The image's own command migrates and starts the server; a job run does
  # neither.
  input = jsonencode({
    containerOverrides = [
      {
        name    = var.container_name
        command = concat(["node", "dist/jobs.js"], each.value.jobs)
      }
    ]
  })
}

# ── "The jobs stopped running" ──
# Every run ends with a `jobs_done` log line. No such line for a while means the
# schedule, the task or its start-up is broken, and nothing else would say so:
# a job that does not run produces no errors.
# With no schedules (production while paused) silence is expected, not a
# fault: a standing false alarm teaches people to ignore alarms (INF-04).
resource "aws_cloudwatch_log_metric_filter" "jobs_done" {
  name           = "${local.name}-jobs-done"
  log_group_name = var.log_group
  pattern        = "\"jobs_done\""
  metric_transformation {
    name      = "JobRunsFinished"
    namespace = "Nhonga/${var.environment}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "jobs_silent" {
  alarm_name          = "${local.name}-jobs-not-running"
  alarm_description   = "No scheduled job run has finished in ${var.silence_alarm_minutes} minutes. Pending payments are not being settled by the sweep. See docs/runbooks/tarefas-agendadas.md."
  namespace           = "Nhonga/${var.environment}"
  metric_name         = aws_cloudwatch_log_metric_filter.jobs_done.metric_transformation[0].name
  statistic           = "Sum"
  period              = var.silence_alarm_minutes * 60
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = length(var.schedules) > 0 ? "breaching" : "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
  ok_actions          = [var.alarm_topic_arn]
}

# A job that ran and failed logs `job_failed` at error level (also counted by
# the api error-lines alarm); this one fires on the first failure.
resource "aws_cloudwatch_log_metric_filter" "job_failed" {
  name           = "${local.name}-job-failed"
  log_group_name = var.log_group
  pattern        = "\"job_failed\""
  metric_transformation {
    name          = "JobFailures"
    namespace     = "Nhonga/${var.environment}"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "job_failed" {
  alarm_name          = "${local.name}-job-failed"
  alarm_description   = "A scheduled job failed three times in 15 minutes. See docs/runbooks/tarefas-agendadas.md."
  namespace           = "Nhonga/${var.environment}"
  metric_name         = aws_cloudwatch_log_metric_filter.job_failed.metric_transformation[0].name
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  threshold           = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}

output "rule_names" { value = [for r in aws_cloudwatch_event_rule.jobs : r.name] }
output "alarm_arns" {
  value = [aws_cloudwatch_metric_alarm.jobs_silent.arn, aws_cloudwatch_metric_alarm.job_failed.arn]
}
