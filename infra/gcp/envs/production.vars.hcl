# Production on Google Cloud. Built paused: the owner opens it on launch day.
environment = "production"
web_host    = "nhonga.co.mz"
api_host    = "api.nhonga.co.mz"

paused         = true
demo           = false
site_indexable = true

db_tier              = "db-custom-1-3840"
db_high_availability = false
api_min_instances    = 1
api_max_instances    = 6
web_min_instances    = 1
web_max_instances    = 4

armor_enforce       = false
deletion_protection = true
monthly_budget_usd  = 400
