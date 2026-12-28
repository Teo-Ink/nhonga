# ─────────────────────────────────────────────────────────────────────────────
# Staging environment.
#
# Scaled-down production, not a different architecture (06-infrastructure §2):
# the same modules as production, a different tfvars. Applied by CI through the
# staging deploy role, never from a laptop.
# ─────────────────────────────────────────────────────────────────────────────

terraform {
  required_version = ">= 1.9.0"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.70" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }

  # State lives in the bucket created by ../../bootstrap. The account id is
  # filled in by `terraform init -backend-config=...` in CI so this file carries
  # no account-specific value.
  backend "s3" {
    key            = "envs/staging/terraform.tfstate"
    region         = "af-south-1"
    dynamodb_table = "nhonga-tfstate-lock"
    encrypt        = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "nhonga"
      Environment = "staging"
      ManagedBy   = "terraform"
    }
  }
}

# Route 53 health-check metrics exist only in us-east-1 (uptime checks, AUD-10).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = {
      Project     = "nhonga"
      Environment = "staging"
      ManagedBy   = "terraform"
    }
  }
}

variable "region" {
  type    = string
  default = "af-south-1"
}
variable "image_tag" {
  type        = string
  default     = "latest"
  description = "The api image tag to deploy. The deploy pipeline overrides this per release."
}
variable "web_image_tag" {
  type        = string
  default     = "latest"
  description = "The web image tag to deploy. The deploy pipeline advances it per release."
}
variable "alarm_email" {
  type        = string
  default     = ""
  description = "Email for CloudWatch alarm notifications (OPS-02). Empty: subscribe later."
}
variable "domain" {
  type        = string
  default     = "nhonga.co.mz"
  description = "Registered domain (hosted zone in Route 53). Staging answers at staging.<domain> and api-staging.<domain> once certificate_arn is set."
}
variable "certificate_arn" {
  type        = string
  default     = "arn:aws:acm:af-south-1:526156223765:certificate/007dd4e3-478c-4c99-b527-fdb81bfbe76b"
  description = "ACM certificate for <domain> and *.<domain> (OPS-07). Empty: no HTTPS, the ALB serves HTTP on 80 and the api on 8080."
}

# Real payments and real SMS on staging (OPS-13). Both start off: staging keeps
# the simulated flows until the owner has put the tokens in Secrets Manager
# (docs/runbooks/pagamentos-sms-reais.md). Turning one on with a placeholder
# token leaves the API running, but every payment or SMS fails.
variable "payments_live" {
  type        = bool
  default     = true # live gateway since 05/12/2026 (OPS-14); false returns to the simulator
  description = "true: money enters through the gateway in checkout_primary (its secrets must be set). false: the on-site simulator."
}
variable "checkout_primary" {
  type        = string
  default     = "paysuite" # since 17/12/2026: the PaySuite account is active (PAY-12). REAL money: test with 10 MT.
  description = "Gateway used when payments_live is true: paysuite (M-Pesa and e-Mola, real money) or pawapay (sandbox, M-Pesa)."
  validation {
    condition     = contains(["pawapay", "paysuite"], var.checkout_primary)
    error_message = "checkout_primary must be pawapay or paysuite."
  }
}
variable "pawapay_base_url" {
  type        = string
  default     = "https://api.sandbox.pawapay.io"
  description = "PawaPay API: the sandbox (no real money) or https://api.pawapay.io (real money, low-value tests only)."
}
variable "play_store_url" {
  type        = string
  default     = ""
  description = "Address of the app on Google Play, once published. Empty: the sign-in page says \"em breve\"."
}

variable "app_store_url" {
  type        = string
  default     = ""
  description = "Address of the app on the App Store, once published. Empty: the sign-in page says \"em breve\"."
}

variable "sms_live" {
  type        = bool
  default     = true # real codes by MozeSMS since 27/12/2026 (AUTH-14)
  description = "true: sign-in codes go out by real SMS (SMS_GATEWAY_TOKEN must be set). false: the code is shown on screen."
}
variable "sms_provider" {
  type        = string
  default     = "mozesms"
  description = "SMS adapter: mozesms (AUTH-14), budgetsms, or generic (JSON POST to SMS_GATEWAY_URL)."
}

data "aws_caller_identity" "current" {}

locals {
  project = "nhonga"
  env     = "staging"
  azs     = ["af-south-1a", "af-south-1b"]
  ecr_url = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${local.project}-api"
  web_ecr = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${local.project}-web"

  web_port      = 3001
  api_port      = 3000
  api_http_port = 8080 # api on the load balancer when there is no certificate

  # With a certificate, staging has its own names and everything is HTTPS
  # (OPS-07). One level only: the certificate covers *.<domain>.
  https_on = var.certificate_arn != ""
  web_host = "staging.${var.domain}"
  api_host = "api-staging.${var.domain}"
  web_url  = local.https_on ? "https://${local.web_host}" : "http://${module.alb.dns_name}"
  api_url  = local.https_on ? "https://${local.api_host}" : "http://${module.alb.dns_name}:${local.api_http_port}"

  # The plain-HTTP api port is only opened while there is no certificate.
  api_public_port = local.https_on ? 0 : local.api_http_port
}

# Staging is always on from 1 January 2027 (owner's decision, 26 Dec 2026): the
# testers and the app stores open an app that talks to it. Until then it is off
# at 20:00 and at 02:00 and only switched on by hand. The last switch-off is on
# 31 December at 02:00; it comes on that morning at 08:00 and stays on.
# docs/runbooks/horario-staging.md.
locals {
  office_hours = {
    sleep       = "cron(0 2,20 * * ? *)"
    sleep_until = "2026-12-31T04:00:00Z"
    wake        = "cron(0 8 * * ? *)"
    wake_from   = "2026-12-31T04:00:00Z"
  }
}

module "network" {
  source      = "../../modules/network"
  project     = local.project
  environment = local.env
  azs         = local.azs
}

module "security_groups" {
  source      = "../../modules/security-groups"
  project     = local.project
  environment = local.env
  vpc_id      = module.network.vpc_id
  app_port    = local.api_port

  web_port        = local.web_port
  api_public_port = local.api_public_port

  # Camilink and Feito test servers share this database server (added by hand
  # in Dec 2026; kept here so an apply does not cut them off).
  extra_database_clients = [
    { description = "Camilink staging: Postgres from camilink API tasks", security_group_id = "sg-0fa3cd17f51737c52" },
    { description = "camilink-prod beta tasks", security_group_id = "sg-0eaa3b06cb3172127" },
    { description = "feito staging api", security_group_id = "sg-04d154be199af2c65" },
  ]
}

module "database" {
  source            = "../../modules/database"
  project           = local.project
  environment       = local.env
  subnet_ids        = module.network.private_subnet_ids
  security_group_id = module.security_groups.database_sg_id
  # Staging is scaled down: single-AZ, smaller instance.
  instance_class = "db.t4g.small"
  multi_az       = false
}

module "secrets" {
  source      = "../../modules/secrets"
  project     = local.project
  environment = local.env
  db_host     = module.database.address
  db_port     = module.database.port
  db_name     = module.database.db_name
  db_username = module.database.username
  db_password = module.database.password

  # Simulated SMS shows the login code on screen: limit sign-in to the team (P0-05).
  otp_dev_allowlist = true

  # AI assistant: placeholder until the owner puts the key (runbooks/segredos.md).
  optional = [
    "ANTHROPIC_API_KEY",
    "SENTRY_DSN",
    # Sign in with Google/Facebook (AUTH-10); off until real values are put.
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "FACEBOOK_APP_ID",
    "FACEBOOK_APP_SECRET",
    # Sign-in code by WhatsApp (AUTH-12); off until real values are put.
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_ACCESS_TOKEN",
    # App Store / Google Play reviewers sign in with one test number and a
    # fixed code, "841234567:123456" (runbooks/lojas-de-apps.md); off while
    # the placeholder is there.
    "STORE_REVIEW_LOGIN",
    # Real payments and SMS (OPS-13); used only when payments_live / sms_live.
    "PAWAPAY_API_TOKEN",
    # PaySuite (PAY-12): put by the owner with paysuite-ligar.cmd.
    "PAYSUITE_API_TOKEN",
    "PAYSUITE_WEBHOOK_SECRET",
    "SMS_GATEWAY_URL",
    "SMS_GATEWAY_TOKEN",
  ]
}

module "alb" {
  source            = "../../modules/alb"
  project           = local.project
  environment       = local.env
  vpc_id            = module.network.vpc_id
  public_subnet_ids = module.network.public_subnet_ids
  security_group_id = module.security_groups.alb_sg_id
  app_port          = local.api_port
  certificate_arn   = var.certificate_arn

  web_port        = local.web_port
  api_public_port = local.api_public_port
  api_host        = local.https_on ? local.api_host : ""
}

# Public names (OPS-07). The hosted zone is created once by hand
# (docs/runbooks/https.md); the records are managed here.
data "aws_route53_zone" "public" {
  count = local.https_on ? 1 : 0
  name  = var.domain
}

resource "aws_route53_record" "public" {
  for_each = local.https_on ? toset([local.web_host, local.api_host]) : toset([])
  zone_id  = data.aws_route53_zone.public[0].zone_id
  name     = each.value
  type     = "A"

  alias {
    name                   = module.alb.dns_name
    zone_id                = module.alb.zone_id
    evaluate_target_health = true
  }
}

# Private DNS inside the VPC: the web tasks reach the api as
# api.nhonga-staging.local without leaving the network.
resource "aws_service_discovery_private_dns_namespace" "internal" {
  name        = "${local.project}-${local.env}.local"
  description = "Service-to-service names for ${local.env}"
  vpc         = module.network.vpc_id
}

# Container registry for the api image (shared across environments; created here
# so staging is self-contained on first apply).
resource "aws_ecr_repository" "api" {
  name                 = "${local.project}-api"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_repository" "web" {
  name                 = "${local.project}-web"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecs_cluster" "this" {
  name = "${local.project}-${local.env}"
  setting {
    # Off since 26 Dec 2026 (cost): the alarms use the free AWS/ECS metrics.
    name  = "containerInsights"
    value = "disabled"
  }
}

module "api" {
  source            = "../../modules/ecs-service"
  project           = local.project
  environment       = local.env
  service_name      = "api"
  cluster_arn       = aws_ecs_cluster.this.arn
  cluster_name      = aws_ecs_cluster.this.name
  image             = "${local.ecr_url}:${var.image_tag}"
  app_port          = local.api_port
  region            = var.region
  subnet_ids        = module.network.private_subnet_ids
  security_group_id = module.security_groups.tasks_sg_id
  target_group_arn  = module.alb.target_group_arn
  # Staging runs a lighter floor.
  desired_count = 1
  min_count     = 1
  max_count     = 4
  office_hours  = local.office_hours

  # A revision registered by terraform carries the image that is running, so
  # the scheduled jobs (which use the latest revision) can always start.
  image_from_running_service = true

  service_discovery              = true
  service_discovery_namespace_id = aws_service_discovery_private_dns_namespace.internal.id

  # By default staging tests the whole flow with simulated SMS and payments:
  # the login code is shown on screen and payments go through
  # /pagamento/simulador, so no real money moves. NODE_ENV=staging (from the
  # module) keeps the production safety check off for exactly this reason.
  # payments_live and sms_live switch each one to the real provider (OPS-13).
  environment_vars = {
    PAYMENTS_MODE  = var.payments_live ? "live" : "mock"
    CHECKOUT_MODE  = var.payments_live ? "live" : "mock"
    SMS_MODE       = var.sms_live ? "live" : "mock"
    LOG_LEVEL      = "debug"
    APP_VERSION    = var.image_tag
    MEDIA_BUCKET   = module.media.bucket
    MEDIA_CDN_URL  = module.media.cdn_domain == "" ? "" : "https://${module.media.cdn_domain}"
    SEED_DEMO      = "1" # demo catalogue on first start of an empty database
    PUBLIC_WEB_URL = local.web_url
    PUBLIC_API_URL = local.api_url

    # The demo uses the real assistant: cap the monthly spend (AI-01).
    ASSISTANT_MONTHLY_TOKEN_CAP = "500000"

    # The scheduled jobs task runs the periodic jobs, not the api (ARC-02).
    JOBS_IN_API = "false"

    # Compra Protegida with pretend money (BUY-01). Not set in production, where
    # it is therefore off: docs/runbooks/compra-protegida.md.
    PROTECTED_PURCHASE = "simulated"

    # Each code is paid from a prepaid credit: a low ceiling is enough here.
    OTP_MAX_GLOBAL_HOUR = "40"

    # Retention periods of the privacy policy, in days; 0 or unset keeps the
    # records for ever (PRIV-01). Sign-in codes and sessions that have already
    # expired are technical records. RETAIN_MESSAGES_DAYS stays unset until the
    # policy states a period for conversations.
    RETAIN_OTP_DAYS     = "30"
    RETAIN_SESSION_DAYS = "30"

    # Read only in live mode. PaySuite is the gateway (PAY-12); PawaPay stays
    # configured so that going back is one variable. Its callbacks are signed
    # (PAY-07) and its wallets are the ones the sandbox account lists.
    CHECKOUT_PRIMARY                 = var.checkout_primary
    CHECKOUT_BACKUP                  = "none"
    PAWAPAY_BASE_URL                 = var.pawapay_base_url
    PAWAPAY_REQUIRE_SIGNED_CALLBACKS = "true"
    PAWAPAY_METHODS                  = "mpesa,emola"
    SMS_PROVIDER                     = var.sms_provider
    PHOTO_MODERATION                 = "rekognition"
    SMS_SENDER_ID                    = "Nhonga"
  }
  secret_arns = merge(
    {
      DATABASE_URL      = module.secrets.database_url_arn
      ADMIN_API_TOKEN   = module.secrets.admin_api_token_arn
      OTP_DEV_ALLOWLIST = module.secrets.otp_dev_allowlist_arn
    },
    module.secrets.optional_arns,
  )
}

module "web" {
  source            = "../../modules/ecs-service"
  project           = local.project
  environment       = local.env
  service_name      = "web"
  cluster_arn       = aws_ecs_cluster.this.arn
  cluster_name      = aws_ecs_cluster.this.name
  image             = "${local.web_ecr}:${var.web_image_tag}"
  app_port          = local.web_port
  region            = var.region
  subnet_ids        = module.network.private_subnet_ids
  security_group_id = module.security_groups.tasks_sg_id
  target_group_arn  = module.alb.web_target_group_arn
  health_check_path = "/api/health"
  desired_count     = 1
  min_count         = 1
  max_count         = 3
  office_hours      = local.office_hours
  cpu_target        = 45 # next task sooner: one is full near 14 pages a second (PERF-03-B)

  environment_vars = {
    # The Next.js server always runs as production; staging-ness lives in the
    # build arguments (demo mode) and in the api it talks to.
    NODE_ENV = "production"
    API_URL  = "http://api.${aws_service_discovery_private_dns_namespace.internal.name}:${local.api_port}"

    # Without a certificate there is no HTTPS, and browsers drop Secure
    # cookies over plain HTTP. With one, the cookie is Secure ("0").
    SESSION_COOKIE_INSECURE = local.https_on ? "0" : "1"

    # Canonical address for links and metadata. Staging is never indexed.
    SITE_URL = local.web_url

    # The stand-in payment page for CHECKOUT_MODE=mock on the api; gone when
    # payments are real.
    CHECKOUT_SIMULATOR = var.payments_live ? "0" : "1"

    # Photos come from the media CDN (P1-03); the CSP must allow it.
    IMAGE_HOSTS = module.media.cdn_domain

    # APP-LINKS: the sign-in page links to the apps once these are set.
    PLAY_STORE_URL = var.play_store_url
    APP_STORE_URL  = var.app_store_url

    # Staging only: show the store badges before the apps are published,
    # without a link and marked "em breve". Never set this in production.
    APP_BADGES_PREVIEW = "1"
  }
}

module "alarms" {
  source                    = "../../modules/alarms"
  project                   = local.project
  environment               = local.env
  alarm_email               = var.alarm_email
  alb_arn_suffix            = module.alb.arn_suffix
  target_group_arn_suffixes = { api = module.alb.target_group_arn_suffix, web = module.alb.web_target_group_arn_suffix }
  cluster_name              = aws_ecs_cluster.this.name
  service_names             = ["api", "web"]
  db_identifier             = module.database.identifier
  db_allocated_storage_gb   = module.database.allocated_storage_gb
  api_log_group             = module.api.log_group
  sleeps                    = true
}

# One page with what the alarms watch (OBS-04). Free: see the module.
module "dashboard" {
  source                      = "../../modules/dashboard"
  project                     = local.project
  environment                 = local.env
  region                      = var.region
  alb_arn_suffix              = module.alb.arn_suffix
  api_target_group_arn_suffix = module.alb.target_group_arn_suffix
  web_target_group_arn_suffix = module.alb.web_target_group_arn_suffix
  cluster_name                = aws_ecs_cluster.this.name
  db_identifier               = module.database.identifier
  alarm_arns                  = concat(module.alarms.alarm_arns, module.scheduled_jobs.alarm_arns)
}

# Scheduled jobs run as one task of the api image, not on timers inside every
# api task (ARC-02). The api has JOBS_IN_API=false, so these schedules are the
# only place the jobs run; the "jobs-not-running" alarm says if they stop.
module "scheduled_jobs" {
  source             = "../../modules/scheduled-jobs"
  project            = local.project
  environment        = local.env
  region             = var.region
  cluster_arn        = aws_ecs_cluster.this.arn
  task_family        = module.api.task_family
  execution_role_arn = module.api.execution_role_arn
  task_role_arn      = module.api.task_role_arn
  subnet_ids         = module.network.private_subnet_ids
  security_group_id  = module.security_groups.tasks_sg_id
  log_group          = module.api.log_group
  alarm_topic_arn    = module.alarms.topic_arn

  schedules = {
    # Payments the gateway never called back about: asked again, then settled,
    # failed or expired.
    payments = { rate = "rate(5 minutes)", jobs = ["checkout-sweep"] }

    # Stale listings, plan reminders, saved-search alerts.
    hourly = { rate = "rate(1 hour)", jobs = ["listing-expiry", "pro-reminders", "alerts"] }

    # Deletes what the privacy policy no longer keeps (PRIV-01).
    daily = { rate = "rate(1 day)", jobs = ["retention"] }
  }
}

output "alb_dns_name" { value = module.alb.dns_name }
output "web_url" { value = local.web_url }
output "api_url" { value = local.api_url }
output "ecr_repository_url" { value = aws_ecr_repository.api.repository_url }
output "web_ecr_repository_url" { value = aws_ecr_repository.web.repository_url }
output "cluster_name" { value = aws_ecs_cluster.this.name }

# Listing photos in S3 behind CloudFront (P1-03, P1-04).
module "media" {
  source         = "../../modules/media"
  project        = local.project
  environment    = local.env
  task_role_name = module.api.task_role_name

  # Off until AWS verifies the account for CloudFront (the first apply failed
  # with "Your account must be verified"). Photos go to S3 and the API serves
  # them. Set to true and re-apply once AWS Support confirms.
  cdn_enabled = false
}

# Web application firewall on the load balancer (P2-05).
# Site and API checked from the internet every 30 s (AUD-10).
module "uptime" {
  source      = "../../modules/uptime"
  providers   = { aws = aws.us_east_1 }
  project     = local.project
  environment = local.env
  alarm_email = var.alarm_email
  notify      = false # staging sleeps on purpose until 31 December (see local.office_hours)

  checks = {
    site = { fqdn = local.web_host, path = "/api/health" }
    api  = { fqdn = local.api_host, path = "/health/ready" }
  }
}

module "waf" {
  source      = "../../modules/waf"
  project     = local.project
  environment = local.env
  alb_arn     = module.alb.arn

  # Camilink's test site uses this load balancer (Dec 2026).
  guest_host_suffix = "camilink.co.mz"
}

# The assistant key was created at the top level by the demo hotfix (AI-00):
# move it into the module instead of recreating it (keeps the owner's value).
moved {
  from = aws_secretsmanager_secret.anthropic_api_key
  to   = module.secrets.aws_secretsmanager_secret.optional["ANTHROPIC_API_KEY"]
}

moved {
  from = terraform_data.anthropic_api_key_placeholder
  to   = module.secrets.terraform_data.put_optional_placeholder["ANTHROPIC_API_KEY"]
}

# AI-09: the API may ask Amazon Rekognition about a photo (PHOTO_MODERATION;
# the call goes to eu-west-1, as Rekognition is not offered in Cape Town). DetectModerationLabels
# takes the image bytes in the request and has no resource to scope to.
resource "aws_iam_role_policy" "api_photo_moderation" {
  name = "photo-moderation"
  role = module.api.task_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "rekognition:DetectModerationLabels"
      Resource = "*"
    }]
  })
}
