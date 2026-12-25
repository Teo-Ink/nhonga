# ─────────────────────────────────────────────────────────────────────────────
# Uptime checks from outside AWS's network view of the app (AUD-10).
#
# Route 53 health checkers in several regions call each URL every 30 seconds
# over HTTPS and look for "ok" in the answer. The alarms catch what the load
# balancer alarms cannot: DNS, certificate, firewall or whole-region failures,
# seen from the internet. Replaces an external service such as UptimeRobot.
#
# Route 53 publishes health-check metrics only in us-east-1, so this module
# runs on a us-east-1 provider (pass it as `providers = { aws = aws.us_east_1 }`)
# and has its own alarm topic there. Its email subscription needs one
# confirmation click, like the main alarm topic.
#
# Cost: about US$ 0.50 per check per month, plus the alarms (free tier: 10).
# ─────────────────────────────────────────────────────────────────────────────

variable "project" { type = string }
variable "environment" { type = string }
variable "enabled" {
  type        = bool
  default     = true
  description = "False creates nothing (production while paused)."
}
variable "notify" {
  type        = bool
  default     = true
  description = "False keeps the checks but sends no email (staging, which sleeps on purpose)."
}
variable "alarm_email" {
  type    = string
  default = ""
}
variable "checks" {
  description = "Name → host and path that must answer 200 with \"ok\" in the body."
  type = map(object({
    fqdn = string
    path = string
  }))
}

locals {
  name   = "${var.project}-${var.environment}"
  checks = var.enabled ? var.checks : {}
}

# Alarm notifications carry no secrets; SSE-KMS would add cost for no gain.
#trivy:ignore:AWS-0095
resource "aws_sns_topic" "uptime" {
  count = var.enabled ? 1 : 0
  name  = "${local.name}-uptime"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.enabled && var.alarm_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.uptime[0].arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_route53_health_check" "this" {
  for_each          = local.checks
  type              = "HTTPS_STR_MATCH"
  fqdn              = each.value.fqdn
  port              = 443
  resource_path     = each.value.path
  search_string     = "ok"
  request_interval  = 30
  failure_threshold = 3
  enable_sni        = true

  tags = {
    Name = "${local.name}-${each.key}"
  }
}

resource "aws_cloudwatch_metric_alarm" "down" {
  for_each            = local.checks
  alarm_name          = "${local.name}-${each.key}-down"
  alarm_description   = "https://${each.value.fqdn}${each.value.path} is not answering from the internet (Route 53 health check)."
  namespace           = "AWS/Route53"
  metric_name         = "HealthCheckStatus"
  dimensions          = { HealthCheckId = aws_route53_health_check.this[each.key].id }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  actions_enabled     = var.notify
  alarm_actions       = [aws_sns_topic.uptime[0].arn]
  ok_actions          = [aws_sns_topic.uptime[0].arn]
}

output "health_check_ids" {
  value = { for k, h in aws_route53_health_check.this : k => h.id }
}
