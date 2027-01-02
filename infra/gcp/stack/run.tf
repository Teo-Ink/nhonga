# ── The API and the site on Cloud Run ────────────────────────────────────────
locals {
  api_env = {
    # "staging" or "production", as on AWS. Only "production" makes the API
    # refuse to start with pretend payments or pretend SMS (SEC-08).
    NODE_ENV       = var.environment
    CORS_ORIGINS   = local.web_url
    APP_VERSION    = var.image_tag
    LOG_LEVEL      = var.demo ? "debug" : "info"
    PUBLIC_WEB_URL = local.web_url
    PUBLIC_API_URL = local.api_url

    # Google's load balancer adds two entries to X-Forwarded-For (GCP-01).
    TRUST_PROXY_HOPS = "2"

    MEDIA_STORE          = "gcs"
    MEDIA_BUCKET         = google_storage_bucket.media.name
    PHOTO_MODERATION     = "vision"
    GOOGLE_CLOUD_PROJECT = var.project_id

    JOBS_IN_API = "false"
    SEED_DEMO   = var.demo ? "1" : "0"

    PAYMENTS_MODE                    = var.payments_live ? "live" : "mock"
    CHECKOUT_MODE                    = var.payments_live ? "live" : "mock"
    CHECKOUT_PRIMARY                 = var.checkout_primary
    CHECKOUT_BACKUP                  = "none"
    PAWAPAY_BASE_URL                 = var.pawapay_base_url
    PAWAPAY_REQUIRE_SIGNED_CALLBACKS = "true"
    PAWAPAY_METHODS                  = "mpesa,emola"
    PROTECTED_PURCHASE               = var.protected_purchase

    SMS_MODE            = var.sms_live ? "live" : "mock"
    SMS_PROVIDER        = var.sms_provider
    SMS_SENDER_ID       = "TCCS"
    SMS_SENDER_FALLBACK = "ESHOP"

    ASSISTANT_MONTHLY_TOKEN_CAP = var.demo ? "500000" : "2000000"
    OTP_MAX_GLOBAL_HOUR         = "40"
    RETAIN_OTP_DAYS             = "30"
    RETAIN_SESSION_DAYS         = "30"

    # Listings untouched for 90 days leave search (P2-10); 0 keeps them.
    LISTING_TTL_DAYS = var.demo ? "0" : "90"
  }

  web_env = {
    NODE_ENV                = "production"
    API_URL                 = google_cloud_run_v2_service.api.uri
    SITE_URL                = local.web_url
    SESSION_COOKIE_INSECURE = "0"
    TRUSTED_PROXY_HOPS      = "2"
    CHECKOUT_SIMULATOR      = var.payments_live ? "0" : "1"
    SITE_INDEXABLE          = var.site_indexable ? "1" : "0"
    PLAY_STORE_URL          = var.play_store_url
    APP_STORE_URL           = var.app_store_url
    APP_BADGES_PREVIEW      = var.demo ? "1" : "0"
  }

  # Paused: closed to the outside and scaled to nothing.
  ingress = var.paused ? "INGRESS_TRAFFIC_INTERNAL_ONLY" : "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
}

resource "google_cloud_run_v2_service" "api" {
  name                = "${local.name}-api"
  location            = var.region
  ingress             = local.ingress
  deletion_protection = false
  labels              = local.labels

  # Both services are public products, so Cloud Run does not ask callers for a
  # Google identity. The organisation refuses the older way (allUsers). What
  # keeps strangers off the container is the ingress rule above: only the load
  # balancer, with the firewall, and our own network.
  invoker_iam_disabled = true

  template {
    service_account                  = google_service_account.api.email
    timeout                          = "60s"
    max_instance_request_concurrency = 80
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"

    scaling {
      min_instance_count = var.paused ? 0 : var.api_min_instances
      max_instance_count = var.api_max_instances
    }

    # Private addresses (the database) go through the network; calls to the
    # outside (SMS, payments, the assistant) leave directly.
    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"
      network_interfaces {
        network    = google_compute_network.this.id
        subnetwork = google_compute_subnetwork.run.id
      }
    }

    containers {
      image = local.api_image

      ports {
        container_port = 3000
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        # Always allocated: jobs started inside a request (SMS, moderation)
        # finish after the answer has gone out.
        cpu_idle          = false
        startup_cpu_boost = true
      }

      dynamic "env" {
        for_each = { for k, v in local.api_env : k => v if v != "" }
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.all_secret_ids
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      # The image migrates the database before it listens: give it five minutes.
      dynamic "startup_probe" {
        for_each = local.bootstrapping ? [] : [1]
        content {
          period_seconds    = 10
          timeout_seconds   = 5
          failure_threshold = 30
          http_get {
            path = "/health/live"
          }
        }
      }

      dynamic "liveness_probe" {
        for_each = local.bootstrapping ? [] : [1]
        content {
          period_seconds    = 30
          timeout_seconds   = 5
          failure_threshold = 3
          http_get {
            path = "/health/live"
          }
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_version.generated,
    google_secret_manager_secret_version.owner_placeholder,
    google_secret_manager_secret_iam_member.api_generated,
    google_secret_manager_secret_iam_member.api_owner,
    google_artifact_registry_repository_iam_member.pull,
  ]
}

resource "google_cloud_run_v2_service" "web" {
  name                = "${local.name}-web"
  location            = var.region
  ingress             = local.ingress
  deletion_protection = false
  labels              = local.labels

  # Both services are public products, so Cloud Run does not ask callers for a
  # Google identity. The organisation refuses the older way (allUsers). What
  # keeps strangers off the container is the ingress rule above: only the load
  # balancer, with the firewall, and our own network.
  invoker_iam_disabled = true

  template {
    service_account                  = google_service_account.web.email
    timeout                          = "60s"
    max_instance_request_concurrency = 80
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"

    scaling {
      min_instance_count = var.paused ? 0 : var.web_min_instances
      max_instance_count = var.web_max_instances
    }

    # Everything through the network: that is what lets the site call the API,
    # which only accepts the load balancer and this network.
    vpc_access {
      egress = "ALL_TRAFFIC"
      network_interfaces {
        network    = google_compute_network.this.id
        subnetwork = google_compute_subnetwork.run.id
      }
    }

    containers {
      image = local.web_image

      ports {
        container_port = 3001
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "1Gi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      dynamic "env" {
        for_each = { for k, v in local.web_env : k => v if v != "" }
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "startup_probe" {
        for_each = local.bootstrapping ? [] : [1]
        content {
          period_seconds    = 5
          timeout_seconds   = 3
          failure_threshold = 24
          http_get {
            path = "/api/health"
          }
        }
      }
    }
  }

  depends_on = [
    google_artifact_registry_repository_iam_member.pull,
    google_compute_router_nat.this,
  ]
}

# ── Scheduled jobs ───────────────────────────────────────────────────────────
# The same image as the API, started with the job runner instead of the server.
locals {
  schedules = {
    payments = { cron = "*/5 * * * *", jobs = ["checkout-sweep"] }
    hourly   = { cron = "7 * * * *", jobs = ["listing-expiry", "pro-reminders", "alerts"] }
    daily    = { cron = "20 1 * * *", jobs = ["retention"] } # 03:20 in Maputo
  }
}

resource "google_cloud_run_v2_job" "jobs" {
  for_each            = local.bootstrapping ? {} : local.schedules
  name                = "${local.name}-${each.key}"
  location            = var.region
  deletion_protection = false
  labels              = local.labels

  template {
    task_count = 1

    template {
      service_account = google_service_account.api.email
      timeout         = "900s"
      max_retries     = 1

      vpc_access {
        egress = "PRIVATE_RANGES_ONLY"
        network_interfaces {
          network    = google_compute_network.this.id
          subnetwork = google_compute_subnetwork.run.id
        }
      }

      containers {
        image   = local.api_image
        command = ["node"]
        args    = concat(["dist/jobs.js"], each.value.jobs)

        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }

        dynamic "env" {
          for_each = { for k, v in local.api_env : k => v if v != "" }
          content {
            name  = env.key
            value = env.value
          }
        }

        dynamic "env" {
          for_each = local.all_secret_ids
          content {
            name = env.key
            value_source {
              secret_key_ref {
                secret  = env.value
                version = "latest"
              }
            }
          }
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_version.generated,
    google_secret_manager_secret_version.owner_placeholder,
    google_secret_manager_secret_iam_member.api_generated,
    google_secret_manager_secret_iam_member.api_owner,
  ]
}

resource "google_cloud_run_v2_job_iam_member" "scheduler" {
  for_each = google_cloud_run_v2_job.jobs
  name     = each.value.name
  location = var.region
  role     = "roles/run.invoker"
  member   = google_service_account.scheduler.member
}

resource "google_cloud_scheduler_job" "jobs" {
  for_each         = google_cloud_run_v2_job.jobs
  name             = each.value.name
  region           = var.scheduler_region
  schedule         = local.schedules[each.key].cron
  time_zone        = "Etc/UTC"
  paused           = var.paused
  attempt_deadline = "180s"

  retry_config {
    retry_count = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${each.value.name}:run"

    oauth_token {
      service_account_email = google_service_account.scheduler.email
    }
  }

  depends_on = [google_project_service.this, google_cloud_run_v2_job_iam_member.scheduler]
}
