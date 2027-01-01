output "lb_ip" {
  description = "Point the A records of both names here (Route 53, zone nhonga.co.mz)."
  value       = google_compute_global_address.lb.address
}

output "web_url" {
  value = local.web_url
}

output "api_url" {
  value = local.api_url
}

output "image_repository" {
  description = "Where the pipeline pushes images."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.images.repository_id}"
}

output "api_service" {
  value = google_cloud_run_v2_service.api.name
}

output "web_service" {
  value = google_cloud_run_v2_service.web.name
}

output "media_bucket" {
  value = google_storage_bucket.media.name
}

output "database_instance" {
  value = google_sql_database_instance.this.name
}

output "owner_secrets" {
  description = "Secrets the owner fills in by hand."
  value       = sort([for s in google_secret_manager_secret.owner : s.secret_id])
}

output "api_image" {
  description = "What is deployed now (the pipeline reuses it for a plan)."
  value       = var.api_image
}

output "web_image" {
  value = var.web_image
}
