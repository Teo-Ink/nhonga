# Operations dashboard (OBS-04): one page with what the alarms watch. The
# alarms say that something is wrong; this page shows its shape: traffic,
# errors, response time, the two services, the database, the firewall, the
# payment and sign-in warnings, and the scheduled jobs.
#
# The page itself is dashboard.json.tftpl. CloudWatch gives three dashboards
# of up to 50 metrics free of charge; this one has 27.

variable "project" { type = string }
variable "environment" { type = string }
variable "region" { type = string }
variable "alb_arn_suffix" { type = string }
variable "api_target_group_arn_suffix" { type = string }
variable "web_target_group_arn_suffix" { type = string }
variable "cluster_name" { type = string }
variable "db_identifier" { type = string }
variable "alarm_arns" {
  type        = list(string)
  description = "Alarms shown at the top of the page, with their current state."
}

locals {
  name = "${var.project}-${var.environment}"
}

# web_acl: the firewall is named like everything else here (modules/waf).
resource "aws_cloudwatch_dashboard" "operations" {
  dashboard_name = "${local.name}-operations"
  dashboard_body = templatefile("${path.module}/dashboard.json.tftpl", {
    region      = var.region
    environment = var.environment
    alb         = var.alb_arn_suffix
    api_tg      = var.api_target_group_arn_suffix
    web_tg      = var.web_target_group_arn_suffix
    cluster     = var.cluster_name
    db          = var.db_identifier
    alarm_arns  = var.alarm_arns
    web_acl     = local.name
  })
}

output "name" { value = aws_cloudwatch_dashboard.operations.dashboard_name }
