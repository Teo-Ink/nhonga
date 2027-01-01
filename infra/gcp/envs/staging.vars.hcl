# Demonstration site on Google Cloud. Nothing secret belongs in this file.
# (Named .vars.hcl, not .tfvars: the repository ignores *.tfvars so that a
# file with secrets can never be committed by accident.)
environment = "staging"
web_host    = "staging.nhonga.co.mz"
api_host    = "api-staging.nhonga.co.mz"

demo               = true
protected_purchase = "simulated"
# Pretend SMS and payments until the owner has put the PaySuite and MozeSMS
# secrets in this project; then both become true, as on AWS.
sms_live           = false
payments_live      = false
site_indexable     = false

db_tier              = "db-g1-small"
db_high_availability = false
api_min_instances    = 1
web_min_instances    = 1

armor_enforce       = false
deletion_protection = true
monthly_budget_usd  = 150
