# ── Secrets ──────────────────────────────────────────────────────────────────
# Values live in Secret Manager only. Cloud Run reads the latest version when
# an instance starts; nothing secret is written in this repository.
locals {
  generated_secrets = {
    DATABASE_URL    = local.database_url
    ADMIN_API_TOKEN = random_password.admin_token.result
  }

  # Set by hand, never by Terraform after the first placeholder.
  owner_secrets = var.demo ? setunion(var.optional_secrets, ["OTP_DEV_ALLOWLIST"]) : var.optional_secrets

  all_secret_ids = merge(
    { for k, s in google_secret_manager_secret.generated : k => s.secret_id },
    { for k, s in google_secret_manager_secret.owner : k => s.secret_id },
  )
}

resource "random_password" "admin_token" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "generated" {
  for_each  = toset(["DATABASE_URL", "ADMIN_API_TOKEN"])
  secret_id = "${local.name}-${each.key}"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_secret_manager_secret_version" "generated" {
  for_each    = google_secret_manager_secret.generated
  secret      = each.value.id
  secret_data = local.generated_secrets[each.key]
}

resource "google_secret_manager_secret" "owner" {
  for_each  = local.owner_secrets
  secret_id = "${local.name}-${each.key}"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

# Written once so the API can start. The owner adds the real value as a new
# version (docs/runbooks/google-cloud.md); later applies leave it alone.
resource "google_secret_manager_secret_version" "owner_placeholder" {
  for_each    = google_secret_manager_secret.owner
  secret      = each.value.id
  secret_data = each.key == "OTP_DEV_ALLOWLIST" ? "definir-numeros" : "definir-chave"

  lifecycle {
    ignore_changes = [secret_data, enabled]
  }
}

# Only the API reads secrets, and only these.
resource "google_secret_manager_secret_iam_member" "api_generated" {
  for_each  = google_secret_manager_secret.generated
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.api.member
}

resource "google_secret_manager_secret_iam_member" "api_owner" {
  for_each  = google_secret_manager_secret.owner
  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.api.member
}
