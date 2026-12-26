# Reusable Fargate service. One instantiation per app (api, web, webhooks,
# workers - 06-infrastructure §3). This is the api's shape; the others differ
# only in image, port, sizing and which secrets they receive.

variable "project" { type = string }
variable "environment" { type = string }
variable "service_name" { type = string }
variable "cluster_arn" { type = string }
variable "cluster_name" { type = string }
variable "image" { type = string }
variable "app_port" {
  type    = number
  default = 3000
}
variable "cpu" {
  type    = number
  default = 512 # 0.5 vCPU (06-infrastructure §7)
}
variable "memory" {
  type    = number
  default = 1024 # 1 GB
}
variable "desired_count" {
  type    = number
  default = 2
}
variable "min_count" {
  type    = number
  default = 2
}
variable "max_count" {
  type    = number
  default = 8
}
variable "office_hours" {
  description = "When the service is switched off and on (Maputo time). Null: always on."
  type = object({
    sleep       = string
    sleep_until = optional(string) # last moment it is switched off; null: no end
    wake        = string
    wake_from   = string
  })
  default = null
}
variable "cpu_target" {
  description = "Average CPU (percent) the service is kept at. Lower asks for the next task sooner."
  type        = number
  default     = 60
}
variable "subnet_ids" { type = list(string) }
variable "assign_public_ip" {
  type        = bool
  default     = false
  description = "Give tasks a public address, for subnets without a NAT (lean start, OPS-16). Inbound traffic is still only what the security group allows."
}
variable "security_group_id" { type = string }
variable "target_group_arn" { type = string }
variable "region" { type = string }
# Plain environment variables (non-secret).
variable "environment_vars" {
  type    = map(string)
  default = {}
}
# Secrets injected from Secrets Manager by ARN: { ENV_NAME = secret_arn }.
variable "secret_arns" {
  type    = map(string)
  default = {}
}
variable "health_check_path" {
  type    = string
  default = "/health/live"
}
# Register the service in a Cloud Map private DNS namespace as
# <service_name>.<namespace>, so other services in the VPC can call it
# directly. A separate flag, because the namespace id is only known after
# apply and count must be known at plan time.
variable "service_discovery" {
  type    = bool
  default = false
}
variable "service_discovery_namespace_id" {
  type    = string
  default = ""
}

# Which image the task definition registered HERE carries.
#
# The deploy pipeline, not terraform, advances the image: it copies the latest
# revision and swaps the image. But whenever terraform changes this task
# definition (a new variable, a new secret), the revision it registers becomes
# the latest of the family, and anything that runs "the latest revision"
# (the scheduled jobs) uses it at once. With var.image alone that revision
# pointed at a tag that is never pushed, so those runs could not start until
# the next deploy.
#
# true: carry the image the service is running now, so a revision registered
# by terraform is always runnable. Needs the service to exist already; leave
# false for the very first apply of an environment and turn on afterwards.
variable "image_from_running_service" {
  type    = bool
  default = false
}

data "aws_ecs_service" "running" {
  count        = var.image_from_running_service ? 1 : 0
  service_name = var.service_name
  cluster_arn  = var.cluster_arn
}

data "aws_ecs_container_definition" "running" {
  count           = var.image_from_running_service ? 1 : 0
  task_definition = data.aws_ecs_service.running[0].task_definition
  container_name  = var.service_name
}

locals {
  name  = "${var.project}-${var.environment}-${var.service_name}"
  image = var.image_from_running_service ? data.aws_ecs_container_definition.running[0].image : var.image
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/ecs/${local.name}"
  retention_in_days = 30
  tags              = { Name = local.name }
}

# ── Task execution role: what ECS needs to START the task ──
data "aws_iam_policy_document" "execution_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${local.name}-exec"
  assume_role_policy = data.aws_iam_policy_document.execution_assume.json
}

resource "aws_iam_role_policy_attachment" "execution_managed" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Only the specific secrets this service is given, nothing wider.
data "aws_iam_policy_document" "execution_secrets" {
  count = length(var.secret_arns) > 0 ? 1 : 0
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = values(var.secret_arns)
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  count  = length(var.secret_arns) > 0 ? 1 : 0
  name   = "read-injected-secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets[0].json
}

# ── Task role: what the APPLICATION itself may do in AWS ──
# Empty by design. The API talks to Postgres and Redis over the network, not
# through the AWS API. A permission is added here only when the code genuinely
# needs one (e.g. KMS decrypt for the field cipher, once that is built).
resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.execution_assume.json
}

resource "aws_ecs_task_definition" "this" {
  family                   = local.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([
    {
      name      = var.service_name
      image     = local.image
      essential = true
      portMappings = [
        { containerPort = var.app_port, protocol = "tcp" }
      ]
      environment = [
        for k, v in merge({ PORT = tostring(var.app_port), NODE_ENV = var.environment }, var.environment_vars) :
        { name = k, value = v }
      ]
      secrets = [
        for k, arn in var.secret_arns : { name = k, valueFrom = arn }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.this.name
          "awslogs-region"        = var.region
          "awslogs-stream-prefix" = var.service_name
        }
      }
      healthCheck = {
        command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:${var.app_port}${var.health_check_path}').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
        interval    = 30
        timeout     = 10 # a busy task answers slowly; 5 s took it out mid-spike (PERF-03-C)
        retries     = 3
        startPeriod = 20
      }
    }
  ])
  tags = { Name = local.name }
}

resource "aws_service_discovery_service" "this" {
  count = var.service_discovery ? 1 : 0
  name  = var.service_name

  dns_config {
    namespace_id   = var.service_discovery_namespace_id
    routing_policy = "MULTIVALUE"
    dns_records {
      type = "A"
      ttl  = 10
    }
  }

  # ECS reports task health to Cloud Map, so unhealthy tasks leave DNS.
  health_check_custom_config {}
  tags = { Name = local.name }

  lifecycle {
    # The AWS API returns no custom health-check block for services created
    # this way, so the provider wants to replace the service on every apply,
    # and Cloud Map refuses to delete a service with running tasks (INF-03).
    ignore_changes = [health_check_custom_config]
  }
}

resource "aws_ecs_service" "this" {
  name            = var.service_name
  cluster         = var.cluster_arn
  task_definition = aws_ecs_task_definition.this.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  # Rolling deploy with circuit breaker + auto-rollback (06-infrastructure §5):
  # a new task set must pass health checks before old tasks drain.
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = [var.security_group_id]
    assign_public_ip = var.assign_public_ip
  }

  load_balancer {
    target_group_arn = var.target_group_arn
    container_name   = var.service_name
    container_port   = var.app_port
  }

  dynamic "service_registries" {
    for_each = aws_service_discovery_service.this
    content {
      registry_arn = service_registries.value.arn
    }
  }

  # Give a new task time to boot and pass health checks before the LB counts it.
  health_check_grace_period_seconds = 30

  lifecycle {
    # The image tag is advanced by the deploy pipeline, not by terraform apply.
    ignore_changes = [task_definition]
  }
  tags = { Name = local.name }
}

# ── Autoscaling: target-track CPU between min and max ──
resource "aws_appautoscaling_target" "this" {
  max_capacity       = var.max_count
  min_capacity       = var.min_count
  resource_id        = "service/${var.cluster_name}/${aws_ecs_service.this.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${local.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension
  service_namespace  = aws_appautoscaling_target.this.service_namespace

  target_tracking_scaling_policy_configuration {
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
    target_value       = var.cpu_target
    scale_in_cooldown  = 120
    scale_out_cooldown = 30
  }
}

# ── Switched off when nobody is using it (staging only) ──
# "sleep" takes the service to zero tasks. "wake" brings it back every morning
# from `wake_from` on; before that date it is only switched on by hand.
resource "aws_appautoscaling_scheduled_action" "sleep" {
  count              = var.office_hours == null ? 0 : 1
  name               = "${local.name}-sleep"
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  schedule           = var.office_hours.sleep
  end_time           = var.office_hours.sleep_until
  timezone           = "Africa/Maputo"
  scalable_target_action {
    min_capacity = 0
    max_capacity = 0
  }
}

resource "aws_appautoscaling_scheduled_action" "wake" {
  count              = var.office_hours == null ? 0 : 1
  name               = "${local.name}-wake"
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  schedule           = var.office_hours.wake
  start_time         = var.office_hours.wake_from
  timezone           = "Africa/Maputo"
  scalable_target_action {
    min_capacity = var.min_count
    max_capacity = var.max_count
  }
  # Two scheduled actions of one service cannot be created at the same time.
  depends_on = [aws_appautoscaling_scheduled_action.sleep]
}

output "service_name" { value = aws_ecs_service.this.name }
output "task_definition_arn" { value = aws_ecs_task_definition.this.arn }
output "log_group" { value = aws_cloudwatch_log_group.this.name }
output "task_role_name" { value = aws_iam_role.task.name }
# For running the same task definition outside the service (scheduled jobs).
output "task_family" { value = aws_ecs_task_definition.this.family }
output "task_role_arn" { value = aws_iam_role.task.arn }
output "execution_role_arn" { value = aws_iam_role.execution.arn }
