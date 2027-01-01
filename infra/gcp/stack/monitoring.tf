# ── Watching it ──────────────────────────────────────────────────────────────
# Fewer alarms than on AWS to begin with, covering the same questions: is it
# up, is it failing, is the database close to a limit, did money need a person.
resource "google_monitoring_notification_channel" "email" {
  count        = var.alarm_email == "" ? 0 : 1
  display_name = "Nhonga ${var.environment} alarms"
  type         = "email"

  labels = {
    email_address = var.alarm_email
  }

  depends_on = [google_project_service.this]
}

locals {
  channels = [for c in google_monitoring_notification_channel.email : c.id]

  uptime = var.paused ? {} : {
    web = { host = var.web_host, path = "/api/health" }
    api = { host = var.api_host, path = "/health/live" }
  }
}

resource "google_monitoring_uptime_check_config" "this" {
  for_each     = local.uptime
  display_name = "${local.name}-${each.key}"
  timeout      = "10s"
  period       = "60s"

  http_check {
    path         = each.value.path
    port         = 443
    use_ssl      = true
    validate_ssl = true
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = each.value.host
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_monitoring_alert_policy" "down" {
  for_each     = google_monitoring_uptime_check_config.this
  display_name = "${local.name}: ${each.key} does not answer"
  combiner     = "OR"

  conditions {
    display_name = "Uptime check failing from two places or more"

    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"${each.value.uptime_check_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "120s"

      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.host"]
      }

      trigger {
        count = 1
      }
    }
  }

  notification_channels = local.channels
}

resource "google_monitoring_alert_policy" "errors" {
  display_name = "${local.name}: server errors (5xx)"
  combiner     = "OR"

  conditions {
    display_name = "More than 10 failed requests in five minutes"

    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/request_count\" AND resource.type=\"cloud_run_revision\" AND metric.label.response_code_class=\"5xx\" AND resource.label.service_name=monitoring.regex.full_match(\"${local.name}-(api|web)\")"
      comparison      = "COMPARISON_GT"
      threshold_value = 10
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }

  notification_channels = local.channels

  depends_on = [google_cloud_run_v2_service.api, google_cloud_run_v2_service.web]
}

resource "google_monitoring_alert_policy" "database" {
  display_name = "${local.name}: database near a limit"
  combiner     = "OR"

  conditions {
    display_name = "Processor above 85% for ten minutes"

    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/cpu/utilization\" AND resource.type=\"cloudsql_database\" AND resource.label.database_id=\"${var.project_id}:${google_sql_database_instance.this.name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.85
      duration        = "600s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
    }
  }

  conditions {
    display_name = "Disk above 80%"

    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/disk/utilization\" AND resource.type=\"cloudsql_database\" AND resource.label.database_id=\"${var.project_id}:${google_sql_database_instance.this.name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "300s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
    }
  }

  notification_channels = local.channels
}

# The API writes a line starting with "ALERT " when a person must look
# (a payment to review, a ledger that does not add up, a return past its date).
resource "google_logging_metric" "alert_lines" {
  name        = "${local.name}-alert-lines"
  description = "Log lines the API marks with ALERT"
  filter      = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.name}-api\" AND (textPayload:\"ALERT \" OR jsonPayload.message:\"ALERT \")"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }

  depends_on = [google_project_service.this]
}

resource "google_monitoring_alert_policy" "alert_lines" {
  display_name = "${local.name}: the API asked for a person"
  combiner     = "OR"

  conditions {
    display_name = "At least one ALERT line"

    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.alert_lines.name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = local.channels
}

resource "google_monitoring_alert_policy" "jobs" {
  count        = local.bootstrapping || var.paused ? 0 : 1
  display_name = "${local.name}: a scheduled job failed"
  combiner     = "OR"

  conditions {
    display_name = "A job run ended in failure"

    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/job/completed_execution_count\" AND resource.type=\"cloud_run_job\" AND metric.label.result=\"failed\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.job_name"]
      }
    }
  }

  notification_channels = local.channels

  depends_on = [google_cloud_run_v2_job.jobs]
}

# ── Spending ─────────────────────────────────────────────────────────────────
resource "google_billing_budget" "monthly" {
  count           = var.billing_account == "" ? 0 : 1
  billing_account = var.billing_account
  display_name    = "${local.name} monthly"

  budget_filter {
    projects = ["projects/${data.google_project.this.number}"]
  }

  amount {
    specified_amount {
      currency_code = "USD"
      units         = tostring(var.monthly_budget_usd)
    }
  }

  threshold_rules {
    threshold_percent = 0.5
  }

  threshold_rules {
    threshold_percent = 0.8
  }

  threshold_rules {
    threshold_percent = 1.0
  }

  threshold_rules {
    threshold_percent = 1.0
    spend_basis       = "FORECASTED_SPEND"
  }
}

data "google_project" "this" {
  project_id = var.project_id
}
