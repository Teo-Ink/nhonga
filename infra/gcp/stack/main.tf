locals {
  project = "nhonga"
  name    = "${local.project}-${var.environment}"

  web_url = "https://${var.web_host}"
  api_url = "https://${var.api_host}"

  # Before the first image is pushed there is nothing to run: Google's sample
  # container stands in so the first apply can create everything else.
  placeholder_image = "us-docker.pkg.dev/cloudrun/container/hello"
  api_image         = var.api_image != "" ? var.api_image : local.placeholder_image
  web_image         = var.web_image != "" ? var.web_image : local.placeholder_image
  bootstrapping     = var.api_image == "" || var.web_image == ""

  labels = {
    project     = local.project
    environment = var.environment
    managed_by  = "terraform"
  }
}

# ── APIs this stack uses ─────────────────────────────────────────────────────
resource "google_project_service" "this" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "billingbudgets.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "cloudscheduler.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "servicenetworking.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
    "vision.googleapis.com",
  ])

  service            = each.value
  disable_on_destroy = false
}

# ── Identities ───────────────────────────────────────────────────────────────
# One per service, each with only what it needs. No key is ever created.
resource "google_service_account" "api" {
  account_id   = "${local.name}-api"
  display_name = "Nhonga API (${var.environment})"
}

resource "google_service_account" "web" {
  account_id   = "${local.name}-web"
  display_name = "Nhonga site (${var.environment})"
}

resource "google_service_account" "scheduler" {
  account_id   = "${local.name}-cron"
  display_name = "Starts the scheduled jobs (${var.environment})"
}
