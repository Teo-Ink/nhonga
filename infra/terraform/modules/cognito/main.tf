# ─────────────────────────────────────────────────────────────────────────────
# Sign-in codes by SMS from Amazon Cognito (owner's decision, 20 Dec 2026).
#
# One user pool for Nhonga, never shared with Bequissa or Camilink, on the
# Essentials feature plan, with passwordless sign-in: SMS one-time code as the
# first factor (`SMS_OTP`) and an app client that allows `ALLOW_USER_AUTH`
# only. There are no passwords. The API drives every sign-in with the admin
# operations, signed by its task role, and the client secret, so nobody can ask
# the pool for an SMS without going through the API's limits (3 per number per
# hour, 10 per day, a daily platform cap: apps/api/src/modules/auth/otp-limits.ts).
# Nhonga keeps issuing its own sessions; Cognito only sends and checks codes.
#
# Region: the pool lives in the same region as the rest of Nhonga (af-south-1,
# D-16), so phone numbers stay with the other personal data. Cognito in Cape
# Town sends its SMS through AWS End User Messaging in Cape Town (Cognito's
# "SMS message Region" table). Bequissa's pool is in eu-west-1 because its
# stack is there; Nhonga has no reason to move personal data out of Africa.
#
# Before launch (by the owner, in the console; docs/runbooks/codigo-de-acesso.md):
# leave the SMS sandbox in af-south-1, allow Mozambique, raise the monthly SMS
# spend limit, and check the price per SMS to Mozambique.
# ─────────────────────────────────────────────────────────────────────────────

variable "project" { type = string }
variable "environment" { type = string }
variable "region" { type = string }

variable "task_role_name" {
  type        = string
  description = "IAM role of the API task, allowed to drive sign-ins on this pool."
}

variable "alarm_topic_arn" {
  type        = string
  description = "SNS topic for the daily-cap alarm (modules/alarms)."
}

variable "api_log_group" {
  type        = string
  description = "API log group: the API logs \"ALERT otp_daily_cap_reached\" at the daily cap."
}

variable "first_auth_factors" {
  type        = list(string)
  default     = ["SMS_OTP"]
  description = "First sign-in factors. SMS_OTP only: no passwords. If AWS refuses a list without PASSWORD, use [\"PASSWORD\", \"SMS_OTP\"]: the app client and the API never use passwords, so nobody gets one."
}

variable "sms_monthly_spend_limit_usd" {
  type        = number
  default     = 0
  description = "Monthly SMS spend limit for the account in this region (End User Messaging, via SNS). 0: leave the account setting alone. AWS starts every account at 1 USD; a higher value needs a quota increase first."
}

variable "budget_monthly_usd" {
  type        = number
  default     = 50
  description = "Monthly budget for SMS charges; an e-mail goes out at 80% and 100%."
}

variable "budget_email" {
  type        = string
  default     = ""
  description = "E-mail for the SMS budget alerts. Empty: no budget is created."
}

data "aws_caller_identity" "current" {}

locals {
  name = "${var.project}-${var.environment}"
}

# ── Who Cognito may be when it sends an SMS ──────────────────────────────────
resource "random_uuid" "sms_external_id" {}

resource "aws_iam_role" "cognito_sms" {
  name = "${local.name}-cognito-sms"

  # Only Cognito, only for this account's user pools, only with the external id.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cognito-idp.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = {
        StringEquals = {
          "sts:ExternalId"    = random_uuid.sms_external_id.result
          "aws:SourceAccount" = data.aws_caller_identity.current.account_id
        }
        ArnLike = {
          "aws:SourceArn" = "arn:aws:cognito-idp:${var.region}:${data.aws_caller_identity.current.account_id}:userpool/*"
        }
      }
    }]
  })
}

# Cognito publishes the SMS straight to a phone number (no topic), which has no
# ARN to scope to: sns:Publish on "*" is what AWS documents for this role.
#trivy:ignore:AWS-0057
resource "aws_iam_role_policy" "cognito_sms" {
  name = "send-sign-in-sms"
  role = aws_iam_role.cognito_sms.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "sns:Publish"
      Resource = "*"
    }]
  })
}

# ── The user pool ────────────────────────────────────────────────────────────
resource "aws_cognito_user_pool" "this" {
  name           = local.name
  user_pool_tier = "ESSENTIALS"

  # The phone number is the user name: "+2588XXXXXXXX".
  username_attributes = ["phone_number"]

  sign_in_policy {
    allowed_first_auth_factors = var.first_auth_factors
  }

  # The code's text. Cognito uses this template for SMS_OTP only while MFA is
  # "OPTIONAL"; nobody ever turns MFA on, so sign-in stays one code.
  mfa_configuration          = "OPTIONAL"
  sms_authentication_message = "Nhonga: o seu código é {####}"
  sms_verification_message   = "Nhonga: o seu código é {####}"

  sms_configuration {
    external_id    = random_uuid.sms_external_id.result
    sns_caller_arn = aws_iam_role.cognito_sms.arn
    sns_region     = var.region
  }

  # No passwords, so nothing to recover by e-mail or SMS; support handles it.
  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }

  admin_create_user_config {
    allow_admin_create_user_only = true
  }

  deletion_protection = var.environment == "production" ? "ACTIVE" : "INACTIVE"

  depends_on = [aws_iam_role_policy.cognito_sms]
}

# The API's client: server-side only, with a secret, USER_AUTH only.
resource "aws_cognito_user_pool_client" "api" {
  name         = "${local.name}-api"
  user_pool_id = aws_cognito_user_pool.this.id

  generate_secret     = true
  explicit_auth_flows = ["ALLOW_USER_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]

  # The API answers with the code within the 10 minutes its own challenge lives.
  auth_session_validity = 10

  # Cognito's tokens are only read once, to confirm the number; Nhonga issues
  # its own session. Keep them short.
  id_token_validity      = 5
  access_token_validity  = 5
  refresh_token_validity = 1
  token_validity_units {
    id_token      = "minutes"
    access_token  = "minutes"
    refresh_token = "days"
  }

  # The API needs to know when a number is new (UserNotFoundException) to
  # create its passwordless user; only the API, with IAM, can call the pool.
  prevent_user_existence_errors = "LEGACY"
  enable_token_revocation       = true
}

# ── The client secret, for the API task ──────────────────────────────────────
# Same pattern as modules/secrets: Terraform owns the container, a one-shot
# put-secret-value writes the value, so plans never read secret material.
resource "aws_secretsmanager_secret" "client_secret" {
  name                    = "${local.name}/COGNITO_CLIENT_SECRET"
  description             = "Secret of the Cognito app client the ${var.environment} API signs in with"
  recovery_window_in_days = 7
}

resource "terraform_data" "put_client_secret" {
  triggers_replace = [
    aws_secretsmanager_secret.client_secret.arn,
    sha256(aws_cognito_user_pool_client.api.client_secret),
  ]
  provisioner "local-exec" {
    command = "aws secretsmanager put-secret-value --region \"$REGION\" --secret-id \"$ID\" --secret-string \"$VALUE\" >/dev/null"
    environment = {
      REGION = var.region
      ID     = aws_secretsmanager_secret.client_secret.arn
      VALUE  = aws_cognito_user_pool_client.api.client_secret
    }
  }
}

# ── What the API task may do on the pool ─────────────────────────────────────
resource "aws_iam_role_policy" "api_sign_in" {
  name = "cognito-sign-in"
  role = var.task_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "cognito-idp:AdminInitiateAuth",
        "cognito-idp:AdminRespondToAuthChallenge",
        "cognito-idp:AdminCreateUser",
      ]
      Resource = aws_cognito_user_pool.this.arn
    }]
  })
}

# ── Spend: account SMS limit, budget, daily-cap alarm ────────────────────────
# Account-wide for this region (every SMS from this account in af-south-1).
resource "aws_sns_sms_preferences" "this" {
  count               = var.sms_monthly_spend_limit_usd > 0 ? 1 : 0
  monthly_spend_limit = var.sms_monthly_spend_limit_usd
  default_sms_type    = "Transactional"
}

resource "aws_budgets_budget" "sms" {
  count        = var.budget_email == "" ? 0 : 1
  name         = "${local.name}-sms"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_monthly_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # SMS charges appear under these services, depending on the path and date.
  cost_filter {
    name   = "Service"
    values = ["Amazon Simple Notification Service", "AWS End User Messaging", "Amazon Pinpoint"]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.budget_email]
  }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.budget_email]
  }
}

# The API logs "ALERT otp_daily_cap_reached" when the platform's daily number
# of codes (OTP_MAX_GLOBAL_DAY) is reached: every further code is refused.
resource "aws_cloudwatch_log_metric_filter" "otp_daily_cap" {
  name           = "${local.name}-otp-daily-cap"
  log_group_name = var.api_log_group
  pattern        = "\"ALERT otp_daily_cap_reached\""
  metric_transformation {
    name          = "OtpDailyCapReached"
    namespace     = "Nhonga/${var.environment}"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "otp_daily_cap" {
  alarm_name          = "${local.name}-otp-daily-cap"
  alarm_description   = "Sign-in codes hit the platform's daily cap: nobody new can sign in today. SMS pumping, or raise OTP_MAX_GLOBAL_DAY."
  namespace           = "Nhonga/${var.environment}"
  metric_name         = aws_cloudwatch_log_metric_filter.otp_daily_cap.metric_transformation[0].name
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}

output "user_pool_id" { value = aws_cognito_user_pool.this.id }
output "user_pool_arn" { value = aws_cognito_user_pool.this.arn }
output "client_id" { value = aws_cognito_user_pool_client.api.id }
output "client_secret_arn" { value = aws_secretsmanager_secret.client_secret.arn }
output "alarm_arn" { value = aws_cloudwatch_metric_alarm.otp_daily_cap.arn }
