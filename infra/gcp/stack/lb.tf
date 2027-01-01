# ── Load balancer, certificate and firewall ──────────────────────────────────
# One public address for both names. DNS stays at Route 53: each name gets
# an A record to `lb_ip` (Google issues the certificate once they point there).
resource "google_compute_global_address" "lb" {
  name = "${local.name}-lb"

  depends_on = [google_project_service.this]
}

resource "google_compute_managed_ssl_certificate" "this" {
  name = "${local.name}-${substr(sha1(join(",", [var.web_host, var.api_host])), 0, 8)}"

  managed {
    domains = [var.web_host, var.api_host]
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "google_compute_ssl_policy" "modern" {
  name            = "${local.name}-tls"
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"
}

resource "google_compute_region_network_endpoint_group" "run" {
  for_each = {
    api = google_cloud_run_v2_service.api.name
    web = google_cloud_run_v2_service.web.name
  }

  name                  = "${local.name}-${each.key}"
  region                = var.region
  network_endpoint_type = "SERVERLESS"

  cloud_run {
    service = each.value
  }
}

resource "google_compute_backend_service" "run" {
  for_each = google_compute_region_network_endpoint_group.run

  name                  = "${local.name}-${each.key}"
  protocol              = "HTTPS"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  security_policy       = google_compute_security_policy.this.id

  backend {
    group = each.value.id
  }

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

resource "google_compute_url_map" "https" {
  name            = "${local.name}-https"
  default_service = google_compute_backend_service.run["web"].id

  host_rule {
    hosts        = [var.api_host]
    path_matcher = "api"
  }

  path_matcher {
    name            = "api"
    default_service = google_compute_backend_service.run["api"].id
  }
}

resource "google_compute_target_https_proxy" "this" {
  name             = "${local.name}-https"
  url_map          = google_compute_url_map.https.id
  ssl_certificates = [google_compute_managed_ssl_certificate.this.id]
  ssl_policy       = google_compute_ssl_policy.modern.id
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "${local.name}-https"
  ip_address            = google_compute_global_address.lb.address
  port_range            = "443"
  target                = google_compute_target_https_proxy.this.id
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

# Plain HTTP only answers with a redirect to HTTPS.
resource "google_compute_url_map" "redirect" {
  name = "${local.name}-redirect"

  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  name    = "${local.name}-redirect"
  url_map = google_compute_url_map.redirect.id
}

resource "google_compute_global_forwarding_rule" "http" {
  name                  = "${local.name}-http"
  ip_address            = google_compute_global_address.lb.address
  port_range            = "80"
  target                = google_compute_target_http_proxy.redirect.id
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

# ── Cloud Armor ──────────────────────────────────────────────────────────────
# The managed rules start in preview (they record, they do not block), as the
# AWS firewall did; armor_enforce=true turns blocking on. The rate limit is
# always enforced.
resource "google_compute_security_policy" "this" {
  name        = local.name
  description = "Firewall in front of the Nhonga site and API (${var.environment})"

  adaptive_protection_config {
    layer_7_ddos_defense_config {
      enable = true
    }
  }

  rule {
    description = "One address: at most 600 requests a minute"
    priority    = 100
    action      = "throttle"

    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }

    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"

      rate_limit_threshold {
        count        = 600
        interval_sec = 60
      }
    }
  }

  dynamic "rule" {
    for_each = {
      1000 = "sqli-v33-stable"
      1010 = "xss-v33-stable"
      1020 = "lfi-v33-stable"
      1030 = "rce-v33-stable"
      1040 = "scannerdetection-v33-stable"
      1050 = "protocolattack-v33-stable"
    }

    content {
      description = "Managed rule ${rule.value}"
      priority    = rule.key
      action      = "deny(403)"
      preview     = !var.armor_enforce

      match {
        expr {
          expression = "evaluatePreconfiguredWaf('${rule.value}', {'sensitivity': 1})"
        }
      }
    }
  }

  rule {
    description = "Everything else passes"
    priority    = 2147483647
    action      = "allow"

    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
  }

  depends_on = [google_project_service.this]
}
