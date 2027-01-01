# Nhonga on Google Cloud (GCP-01). One stack, applied once per environment:
#
#   terraform init -backend-config="bucket=<state bucket>" -backend-config="prefix=nhonga/<env>"
#   terraform apply -var-file=../envs/<env>.vars.hcl -var project_id=<project>
#
# The AWS stack in infra/terraform stays as it is until the move is finished.
terraform {
  required_version = ">= 1.6.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.12"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  backend "gcs" {}
}

provider "google" {
  project = var.project_id
  region  = var.region
}
