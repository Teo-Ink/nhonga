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
    key            = "envs/production/terraform.tfstate"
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
      Environment = "production"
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
      Environment = "production"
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
variable "api_image_from_running_service" {
  type        = bool
  default     = false
  description = "Set true once the api service exists (after the first deploy): terraform then registers task definitions with the image that is running, so the scheduled jobs can always start. False for the first apply, when there is no service to read."
}
variable "domain" {
  type        = string
  default     = "nhonga.co.mz"
  description = "Site domain; the API answers at api.<domain> (P0-08)."
}

variable "sms_provider" {
  type        = string
  default     = "generic"
  description = "SMS adapter: generic (JSON POST to SMS_GATEWAY_URL) or budgetsms (AUTH-12)."
}

variable "web_image_tag" {
  type        = string
  default     = "latest"
  description = "The web image tag to deploy. The deploy pipeline advances it per release."
}

# Launch size (decided by the owner, 9 Dec 2026): the site goes live before the
# public launch, hidden from search engines while the terms are with the
# lawyer, on the cheaper footprint. Before the public launch, set all three
# to true in one PR (docs/runbooks/primeiro-apply-producao.md, "Lançamento").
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

variable "site_indexable" {
  type        = bool
  default     = false
  description = "Let search engines index the site (robots.txt, noindex). Off until the public launch."
}

variable "multi_az_database" {
  type        = bool
  default     = false
  description = "Keep a standby database in a second zone. Off for the quiet start; on before the public launch."
}

variable "nat_per_az" {
  type        = bool
  default     = false
  description = "One NAT gateway per zone. Off for the quiet start (one NAT); on before the public launch."
}

# Lean start (owner's decision, 9 Dec 2026, OPS-16): until there is real
# traffic, one api and one web task (autoscaling still adds more under load),
# a smaller database, and no NAT gateway: tasks run in the public subnets with
# a public address. Inbound traffic still reaches them only from the load
# balancer (tasks security group); the database stays private. About
# US$130-180 a month instead of 250-300. Set false to go back to the full
# size; it is a normal apply, no data is lost.
variable "lean_start" {
  type        = bool
  default     = true
  description = "Run production at the lean size (1+1 tasks, db.t4g.small, no NAT). False for the full size."
}

# Paused (owner's decision, 9 Dec 2026, OPS-17): production exists but runs
# nothing until the SMS and PawaPay production credentials are in place
# (the API refuses to start without them anyway). No api, web or scheduled
# job tasks, and the database is stopped every night by an AWS schedule
# (AWS starts a stopped database again after seven days). What still costs:
# the load balancer, WAF, secrets, logs and database storage, about US$45-50
# a month. To publish: set false, apply, then start the database
# (docs/runbooks/primeiro-apply-producao.md, "Produção em pausa").
variable "paused" {
  type        = bool
  default     = true
  description = "Run nothing in production (0 tasks, no scheduled jobs, database stopped nightly). False to publish."
}

variable "sms_monthly_spend_limit_usd" {
  type        = number
  default     = 0
  description = "Monthly SMS spend limit for the account in af-south-1 (Cognito sign-in codes). 0: leave AWS's setting (1 USD for a new account) alone. Raise it after AWS approves the quota increase (docs/runbooks/codigo-de-acesso.md)."
}

variable "sms_budget_usd" {
  type        = number
  default     = 50
  description = "Monthly AWS Budgets alert for SMS charges (e-mail to alarm_email at 80% and 100%)."
}

variable "alarm_email" {
  type        = string
  default     = ""
  description = "Email for CloudWatch alarm notifications (OPS-02). Empty: subscribe later."
}
variable "certificate_arn" {
  type        = string
  default     = "arn:aws:acm:af-south-1:526156223765:certificate/007dd4e3-478c-4c99-b527-fdb81bfbe76b"
  description = "ACM cert for HTTPS on the registered domain (OQ-1). Required: production never serves HTTP only."

  # A check block only warns and lets apply go ahead; validation stops plan and
  # apply when the certificate is missing (SEC-05).
  validation {
    condition     = can(regex("^arn:aws:acm:[a-z0-9-]+:[0-9]{12}:certificate/.+$", var.certificate_arn))
    error_message = "production requires certificate_arn: the ARN of an ACM certificate for the registered domain (OQ-1). Refusing to plan an HTTP-only production load balancer."
  }
}

data "aws_caller_identity" "current" {}

locals {
  project = "nhonga"
  env     = "production"
  azs     = ["af-south-1a", "af-south-1b"]
  ecr_url = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${local.project}-api"
  web_ecr = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${local.project}-web"

  api_port = 3000
  web_port = 3001
}

module "network" {
  source      = "../../modules/network"
  project     = local.project
  environment = local.env
  azs         = local.azs

  # With one NAT per zone, a zone outage does not cut the other zone off the
  # internet (P2-12). One NAT until the public launch (var.nat_per_az).
  nat_per_az = var.nat_per_az

  # Lean start: no NAT; the tasks are in the public subnets instead.
  nat_enabled = !var.lean_start
}

locals {
  # Lean start: no NAT, so the tasks need the public subnets to reach the
  # internet (PawaPay, SMS, ECR). Full size: private subnets behind the NAT.
  task_subnet_ids = var.lean_start ? module.network.public_subnet_ids : module.network.private_subnet_ids
}

module "security_groups" {
  source      = "../../modules/security-groups"
  project     = local.project
  environment = local.env
  vpc_id      = module.network.vpc_id
  app_port    = local.api_port
  web_port    = local.web_port
}

module "database" {
  source            = "../../modules/database"
  project           = local.project
  environment       = local.env
  subnet_ids        = module.network.private_subnet_ids
  security_group_id = module.security_groups.database_sg_id

  instance_class = var.lean_start ? "db.t4g.small" : "db.t4g.medium"
  multi_az       = var.multi_az_database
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

  # Put by the owner (runbooks/segredos.md): external before the first
  # production deploy; optional (the assistant key) whenever it is ready.
  optional = [
    "ANTHROPIC_API_KEY",
    "SENTRY_DSN",
    # Sign in with Google/Facebook (AUTH-10); off until real values are put.
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "FACEBOOK_APP_ID",
    "FACEBOOK_APP_SECRET",
    # WhatsApp Business: alerts and notices only. Sign-in codes come by SMS
    # from Cognito (module "cognito", 20 Dec 2026).
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_ACCESS_TOKEN",
    # Sign in with Apple on the iPhone app: the app's bundle id,
    # "mz.co.nhonga.app" (docs/runbooks/login-social.md).
    "APPLE_CLIENT_IDS",
    # App Store / Google Play reviewers sign in with one test number and a
    # fixed code, "841234567:123456" (runbooks/lojas-de-apps.md); off while
    # the placeholder is there.
    "STORE_REVIEW_LOGIN",
    # PawaPay is not used while PaySuite is the gateway (PAY-12): its token
    # may stay a placeholder.
    "PAWAPAY_API_TOKEN",
  ]
  # PaySuite collects M-Pesa and e-Mola (PAY-12); runbooks/paysuite.md.
  external = ["PAYSUITE_API_TOKEN", "PAYSUITE_WEBHOOK_SECRET", "SMS_GATEWAY_URL", "SMS_GATEWAY_TOKEN"]
}

# PAY-12: the PawaPay token is optional now. Keep the same secret, so a value
# put by the owner is not lost.
moved {
  from = module.secrets.aws_secretsmanager_secret.external["PAWAPAY_API_TOKEN"]
  to   = module.secrets.aws_secretsmanager_secret.optional["PAWAPAY_API_TOKEN"]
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

  # Site and API on one HTTPS listener, routed by host (P0-08).
  web_port = local.web_port
  api_host = "api.${var.domain}"

  # Access logs for 5 years (INTIC regulation, Decreto 59/2023 art. 42).
  access_log_retention_days = 1825

  # While paused, the site answers with a holding page instead of a 503
  # (GTM-01): prospects open nhonga.co.mz from the sales proposals.
  holding_page_html = var.paused ? local.holding_page_html : ""
  holding_hosts     = [var.domain, "www.${var.domain}"]
}

locals {
  # At most 1024 bytes (ALB fixed response); the module checks it. The button
  # opens WhatsApp to reserve a Loja fundadora place before launch (AUD-07).
  holding_page_html = <<-HTML
    <!doctype html><html lang=pt><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=robots content=noindex><title>Nhonga — brevemente</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center;font:17px/1.5 system-ui,sans-serif;background:#eefcf4;color:#062e22"><div><p style="margin:0;font:800 46px system-ui,sans-serif;color:#0a7a4b">Nhonga</p><h1 style="font-size:26px;line-height:1.2;margin:14px auto;max-width:20ch">Compre e venda em Moçambique a partir de 15 de Janeiro de 2027.</h1><p>Publicar será grátis. As primeiras 100 lojas têm 6 meses de Pro grátis.</p><p><a style="display:inline-block;padding:14px 22px;border-radius:99px;background:#1fd884;color:#062e22;font-weight:700;text-decoration:none" href="https://wa.me/258842872010?text=Quero%20ser%20Loja%20fundadora%20no%20Nhonga">Reservar lugar de Loja fundadora</a></p><p>ceo@tcconsultoria.co.mz · +258&nbsp;84&nbsp;287&nbsp;2010</p></div>
  HTML
}

# Public names. The hosted zone is created once by hand
# (docs/runbooks/https.md); the records are managed here, as in staging.
data "aws_route53_zone" "public" {
  name = var.domain
}

resource "aws_route53_record" "public" {
  for_each = toset([var.domain, "www.${var.domain}", "api.${var.domain}"])
  zone_id  = data.aws_route53_zone.public.zone_id
  name     = each.value
  type     = "A"

  alias {
    name                   = module.alb.dns_name
    zone_id                = module.alb.zone_id
    evaluate_target_health = true
  }
}

# The image registries are shared by both environments and belong to the
# staging layer, which was applied first. Declaring them again here would fail
# the first production apply with RepositoryAlreadyExistsException.
data "aws_ecr_repository" "api" {
  name = "${local.project}-api"
}

resource "aws_service_discovery_private_dns_namespace" "internal" {
  name        = "${local.project}-${local.env}.local"
  description = "Service-to-service names for ${local.env}"
  vpc         = module.network.vpc_id
}

resource "aws_ecs_cluster" "this" {
  name = "${local.project}-${local.env}"
  setting {
    name  = "containerInsights"
    value = "enabled"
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
  app_port          = 3000
  region            = var.region
  subnet_ids        = local.task_subnet_ids
  assign_public_ip  = var.lean_start
  security_group_id = module.security_groups.tasks_sg_id
  target_group_arn  = module.alb.target_group_arn

  desired_count = var.paused ? 0 : (var.lean_start ? 1 : 2)
  min_count     = var.paused ? 0 : (var.lean_start ? 1 : 2)
  max_count     = 8

  # See the variable: on after the first deploy.
  image_from_running_service = var.api_image_from_running_service

  service_discovery              = true
  service_discovery_namespace_id = aws_service_discovery_private_dns_namespace.internal.id

  environment_vars = {
    # Real money and real SMS; the API refuses to start otherwise (SEC-08).
    # PaySuite is the gateway: the PawaPay account has no e-Mola (PAY-12).
    PAYMENTS_MODE    = "live"
    CHECKOUT_MODE    = "live"
    CHECKOUT_PRIMARY = "paysuite"
    CHECKOUT_BACKUP  = "none"
    SMS_MODE         = "live"
    SMS_PROVIDER     = var.sms_provider
    PHOTO_MODERATION = "rekognition"
    SMS_SENDER_ID    = "Nhonga"
    PUBLIC_WEB_URL   = "https://${var.domain}"
    PUBLIC_API_URL   = "https://api.${var.domain}"
    CORS_ORIGINS     = "https://${var.domain}"
    LOG_LEVEL        = "info"
    APP_VERSION      = var.image_tag
    MEDIA_BUCKET     = module.media.bucket
    MEDIA_CDN_URL    = "https://${module.media.cdn_domain}"

    # PawaPay live API (the code defaults to the sandbox) and signed
    # callbacks only (PAY-07). See docs/runbooks/pawapay.md.
    PAWAPAY_BASE_URL                 = "https://api.pawapay.io"
    PAWAPAY_REQUIRE_SIGNED_CALLBACKS = "true"

    # Listings untouched for 90 days leave search (P2-10).
    LISTING_TTL_DAYS = "90"

    # The scheduled jobs task runs the periodic jobs, not the api (ARC-02).
    JOBS_IN_API = "false"

    # Sign-in codes by SMS from Amazon Cognito (module "cognito"). The client
    # secret is in secret_arns below. Limits: 3 per number per hour, 10 per
    # day (code defaults), and this daily cap for the whole platform, which
    # raises the "otp-daily-cap" alarm.
    COGNITO_USER_POOL_ID = module.cognito.user_pool_id
    COGNITO_CLIENT_ID    = module.cognito.client_id
    OTP_MAX_GLOBAL_DAY   = "3000"

    # Retention periods of the privacy policy, in days; 0 or unset keeps the
    # records for ever (PRIV-01). Sign-in codes and sessions that have already
    # expired are technical records. RETAIN_MESSAGES_DAYS stays unset until the
    # policy states a period for conversations.
    RETAIN_OTP_DAYS     = "30"
    RETAIN_SESSION_DAYS = "30"

    # Monthly ceiling on generative-AI tokens (SEC-08); review with real usage.
    ASSISTANT_MONTHLY_TOKEN_CAP = "2000000"
  }
  secret_arns = merge(
    {
      DATABASE_URL          = module.secrets.database_url_arn
      ADMIN_API_TOKEN       = module.secrets.admin_api_token_arn
      COGNITO_CLIENT_SECRET = module.cognito.client_secret_arn
    },
    module.secrets.external_arns,
    module.secrets.optional_arns,
  )
}

# The site (P0-08): Next.js server and BFF, behind the same HTTPS listener.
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
  subnet_ids        = local.task_subnet_ids
  assign_public_ip  = var.lean_start
  security_group_id = module.security_groups.tasks_sg_id
  target_group_arn  = module.alb.web_target_group_arn
  health_check_path = "/api/health"
  desired_count     = var.paused ? 0 : (var.lean_start ? 1 : 2)
  min_count         = var.paused ? 0 : (var.lean_start ? 1 : 2)
  max_count         = 6
  cpu_target        = 45 # next task sooner: one is full near 14 pages a second (PERF-03-B)

  environment_vars = {
    NODE_ENV       = "production"
    API_URL        = "http://api.${aws_service_discovery_private_dns_namespace.internal.name}:${local.api_port}"
    SITE_URL       = "https://${var.domain}"
    SITE_INDEXABLE = var.site_indexable ? "1" : "0"

    # Photos come from the media CDN (P1-03); the CSP must allow it.
    IMAGE_HOSTS = module.media.cdn_domain

    # APP-LINKS: the sign-in page links to the apps once these are set.
    PLAY_STORE_URL = var.play_store_url
    APP_STORE_URL  = var.app_store_url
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

# Sign-in codes by SMS from Amazon Cognito (sign-in standard, 20 Dec 2026):
# Nhonga's own user pool, passwordless, SMS_OTP first factor, in af-south-1.
module "cognito" {
  source          = "../../modules/cognito"
  project         = local.project
  environment     = local.env
  region          = var.region
  task_role_name  = module.api.task_role_name
  alarm_topic_arn = module.alarms.topic_arn
  api_log_group   = module.api.log_group

  sms_monthly_spend_limit_usd = var.sms_monthly_spend_limit_usd
  budget_monthly_usd          = var.sms_budget_usd
  budget_email                = var.alarm_email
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
  subnet_ids         = local.task_subnet_ids
  assign_public_ip   = var.lean_start
  security_group_id  = module.security_groups.tasks_sg_id
  log_group          = module.api.log_group
  alarm_topic_arn    = module.alarms.topic_arn

  # None while paused (OPS-17): they would start tasks against a stopped
  # database.
  schedules = var.paused ? {} : {
    # Payments the gateway never called back about: asked again, then settled,
    # failed or expired.
    payments = { rate = "rate(5 minutes)", jobs = ["checkout-sweep"] }

    # Stale listings, plan reminders, saved-search alerts.
    hourly = { rate = "rate(1 hour)", jobs = ["listing-expiry", "pro-reminders", "alerts"] }

    # Deletes what the privacy policy no longer keeps (PRIV-01).
    daily = { rate = "rate(1 day)", jobs = ["retention"] }
  }
}

# While paused, stop the database every night: AWS starts a stopped instance
# again after seven days, and this puts it back to sleep (OPS-17).
resource "aws_iam_role" "db_sleep" {
  count = var.paused ? 1 : 0
  name  = "${local.project}-${local.env}-db-sleep"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "scheduler.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id } }
    }]
  })
}

resource "aws_iam_role_policy" "db_sleep" {
  count = var.paused ? 1 : 0
  name  = "stop-production-database"
  role  = aws_iam_role.db_sleep[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "rds:StopDBInstance"
      Resource = "arn:aws:rds:${var.region}:${data.aws_caller_identity.current.account_id}:db:${module.database.identifier}"
    }]
  })
}

resource "aws_scheduler_schedule" "db_sleep" {
  count                        = var.paused ? 1 : 0
  name                         = "${local.project}-${local.env}-db-sleep"
  schedule_expression          = "cron(0 3 * * ? *)"
  schedule_expression_timezone = "Africa/Maputo"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:rds:stopDBInstance"
    role_arn = aws_iam_role.db_sleep[0].arn
    input    = jsonencode({ DbInstanceIdentifier = module.database.identifier })
    # A database that is already stopped answers with an error; nothing to retry.
    retry_policy { maximum_retry_attempts = 0 }
  }
}

output "alb_dns_name" { value = module.alb.dns_name }
output "ecr_repository_url" { value = data.aws_ecr_repository.api.repository_url }
output "cluster_name" { value = aws_ecs_cluster.this.name }

# Listing photos in S3 behind CloudFront (P1-03, P1-04).
module "media" {
  source         = "../../modules/media"
  project        = local.project
  environment    = local.env
  task_role_name = module.api.task_role_name
}

# Company website of TC Consultoria e Soluções, on CloudFront (sites/tcconsultoria).
module "company_site" {
  source      = "../../modules/company-site"
  project     = local.project
  environment = local.env
  site_dir    = "${path.root}/../../../../sites/tcconsultoria"
}

output "company_site_url" { value = module.company_site.url }

# Web application firewall on the load balancer (P2-05).
# Site and API checked from the internet every 30 s (AUD-10). Off while
# paused: the holding page has no health endpoint and would raise alarms.
module "uptime" {
  source      = "../../modules/uptime"
  providers   = { aws = aws.us_east_1 }
  project     = local.project
  environment = local.env
  enabled     = !var.paused
  alarm_email = var.alarm_email

  checks = {
    site = { fqdn = var.domain, path = "/api/health" }
    api  = { fqdn = "api.${var.domain}", path = "/health/ready" }
  }
}

module "waf" {
  source      = "../../modules/waf"
  project     = local.project
  environment = local.env
  alb_arn     = module.alb.arn
}

# Account-wide CloudTrail and GuardDuty (P2-05), applied from production only.
module "account_security" {
  source          = "../../modules/account-security"
  project         = local.project
  alarm_topic_arn = module.alarms.topic_arn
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
