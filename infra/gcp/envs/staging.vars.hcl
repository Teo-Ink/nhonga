# Demonstration site on Google Cloud. Nothing secret belongs in this file.
# (Named .vars.hcl, not .tfvars: the repository ignores *.tfvars so that a
# file with secrets can never be committed by accident.)
environment = "staging"
web_host    = "staging.nhonga.co.mz"
api_host    = "api-staging.nhonga.co.mz"

demo               = true
protected_purchase = "simulated"
site_indexable     = false

# Real codes by SMS (MozeSMS) and REAL money (PaySuite), as the demonstration
# had on AWS. The keys were copied to Secret Manager on 1 January 2027.
sms_live         = true
sms_provider     = "mozesms"
payments_live    = true
checkout_primary = "paysuite"

db_tier              = "db-g1-small"
db_high_availability = false
api_min_instances    = 1
web_min_instances    = 1

armor_enforce       = false
deletion_protection = true
monthly_budget_usd  = 150
