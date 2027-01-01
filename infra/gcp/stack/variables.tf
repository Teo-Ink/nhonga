variable "project_id" {
  description = "Google Cloud project that holds this environment."
  type        = string
}

variable "region" {
  description = "Johannesburg, the only Google Cloud region in Africa."
  type        = string
  default     = "africa-south1"
}

variable "scheduler_region" {
  description = "Where Cloud Scheduler keeps the timers. It is not offered in Johannesburg, so the timers live in Belgium; what they start still runs in Johannesburg."
  type        = string
  default     = "europe-west1"
}

variable "environment" {
  description = "staging or production."
  type        = string

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "web_host" {
  description = "Public name of the site, e.g. staging.nhonga.co.mz."
  type        = string
}

variable "api_host" {
  description = "Public name of the API, e.g. api-staging.nhonga.co.mz."
  type        = string
}

variable "api_image" {
  description = "Full Artifact Registry reference of the API image. Empty on the very first apply, before any image exists: a public hello image stands in."
  type        = string
  default     = ""
}

variable "web_image" {
  description = "Full Artifact Registry reference of the site image."
  type        = string
  default     = ""
}

variable "image_tag" {
  description = "Shown by the API as its version."
  type        = string
  default     = "unknown"
}

variable "db_tier" {
  description = "Cloud SQL machine. db-g1-small is the small shared one; db-custom-2-7680 is 2 vCPU and 7.5 GB."
  type        = string
  default     = "db-g1-small"
}

variable "db_high_availability" {
  description = "A standby in a second zone. Off for staging and for a lean start."
  type        = bool
  default     = false
}

variable "db_disk_gb" {
  type    = number
  default = 20
}

variable "api_min_instances" {
  description = "Kept warm. 1 avoids a slow first request; 0 costs nothing while idle."
  type        = number
  default     = 1
}

variable "api_max_instances" {
  type    = number
  default = 4
}

variable "web_min_instances" {
  type    = number
  default = 1
}

variable "web_max_instances" {
  type    = number
  default = 3
}

variable "paused" {
  description = "true: nothing runs and nothing is scheduled (the database stays). Production before its opening day."
  type        = bool
  default     = false
}

variable "deletion_protection" {
  description = "Refuse to destroy the database and the photo bucket."
  type        = bool
  default     = true
}

variable "alarm_email" {
  description = "Who is told when something breaks. Kept out of the public repository: pass it with -var or TF_VAR_alarm_email."
  type        = string
  default     = ""
}

variable "armor_enforce" {
  description = "false: the firewall rules only record what they would block. true: they block."
  type        = bool
  default     = false
}

variable "demo" {
  description = "Demo catalogue, simulated payments page and the staging sign-in allowlist."
  type        = bool
  default     = false
}

variable "payments_live" {
  type    = bool
  default = false
}

variable "sms_live" {
  type    = bool
  default = false
}

variable "sms_provider" {
  type    = string
  default = "none"
}

variable "checkout_primary" {
  type    = string
  default = "none"
}

variable "pawapay_base_url" {
  type    = string
  default = ""
}

variable "protected_purchase" {
  description = "Compra Protegida: empty (off) or simulated."
  type        = string
  default     = ""
}

variable "site_indexable" {
  description = "Whether search engines may index the site."
  type        = bool
  default     = false
}

variable "play_store_url" {
  type    = string
  default = ""
}

variable "app_store_url" {
  type    = string
  default = ""
}

variable "billing_account" {
  description = "Billing account id for the monthly budget alert. Empty: no budget is created."
  type        = string
  default     = ""
}

variable "monthly_budget_usd" {
  type    = number
  default = 300
}

variable "optional_secrets" {
  description = "Values the API can start without. A placeholder is written once; the owner adds the real value as a new version."
  type        = set(string)
  default = [
    "ANTHROPIC_API_KEY",
    "SENTRY_DSN",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "FACEBOOK_APP_ID",
    "FACEBOOK_APP_SECRET",
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_ACCESS_TOKEN",
    "STORE_REVIEW_LOGIN",
    "PAWAPAY_API_TOKEN",
    "PAYSUITE_API_TOKEN",
    "PAYSUITE_WEBHOOK_SECRET",
    "SMS_GATEWAY_URL",
    "SMS_GATEWAY_TOKEN",
  ]
}
