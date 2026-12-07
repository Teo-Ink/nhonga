# Redis-compatible cache (Valkey on ElastiCache) for what every API request
# touches: the general request limit and the cache of public catalogue answers,
# shared by all API tasks (ARC-01, owner's decision of 7 December 2026).
#
# It holds nothing that cannot be rebuilt: counters that expire within a minute
# and catalogue answers that expire within seconds. So there are no snapshots,
# and losing the node costs a moment of per-task counting and a few extra
# queries (the API carries on without it, see apps/api/src/common/redis.module.ts).
#
# Reachable only from the ECS tasks' security group, encrypted in transit and
# at rest, with a password. The address with the password is a secret
# (<project>-<env>/REDIS_URL) that the API task receives as REDIS_URL.

variable "project" { type = string }
variable "environment" { type = string }
variable "region" { type = string }
variable "vpc_id" { type = string }
variable "subnet_ids" { type = list(string) }
variable "tasks_security_group_id" {
  description = "Security group of the ECS tasks: the only source allowed in."
  type        = string
}
variable "node_type" {
  description = "The smallest node is ample for counters and a few hundred cached answers."
  type        = string
  default     = "cache.t4g.micro"
}
variable "replica" {
  description = "Add a standby in another zone with automatic failover (production)."
  type        = bool
  default     = false
}

locals { name = "${var.project}-${var.environment}" }

resource "aws_elasticache_subnet_group" "this" {
  name       = local.name
  subnet_ids = var.subnet_ids
  tags       = { Name = local.name }
}

resource "aws_security_group" "cache" {
  name        = "${local.name}-cache"
  description = "Valkey cache"
  vpc_id      = var.vpc_id

  ingress {
    description     = "Valkey from the tasks only"
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [var.tasks_security_group_id]
  }
  tags = { Name = "${local.name}-cache" }
}

# The tasks' security group lists what they may reach; add the cache.
resource "aws_security_group_rule" "tasks_to_cache" {
  type                     = "egress"
  description              = "Valkey cache only"
  security_group_id        = var.tasks_security_group_id
  from_port                = 6379
  to_port                  = 6379
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.cache.id
}

resource "random_password" "auth" {
  length  = 48
  special = false # goes into a URL
}

resource "aws_elasticache_replication_group" "this" {
  replication_group_id = local.name
  description          = "Request limit and catalogue cache for the ${var.environment} API"

  engine         = "valkey"
  engine_version = "8.0"
  node_type      = var.node_type
  port           = 6379

  num_cache_clusters         = var.replica ? 2 : 1
  automatic_failover_enabled = var.replica
  multi_az_enabled           = var.replica

  subnet_group_name  = aws_elasticache_subnet_group.this.name
  security_group_ids = [aws_security_group.cache.id]

  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.auth.result

  # Nothing here is worth restoring.
  snapshot_retention_limit = 0

  auto_minor_version_upgrade = true
  maintenance_window         = "sun:01:00-sun:02:00" # 03:00 in Maputo
  apply_immediately          = true

  tags = { Name = local.name }
}

locals {
  # rediss:// = TLS. The password has no characters that need escaping.
  redis_url = "rediss://:${random_password.auth.result}@${aws_elasticache_replication_group.this.primary_endpoint_address}:6379"
}

resource "aws_secretsmanager_secret" "redis_url" {
  name                    = "${local.name}/REDIS_URL"
  description             = "Address and password of the ${var.environment} cache, for the API"
  recovery_window_in_days = 7
}

# Same pattern as the database address (modules/secrets): the value is written
# by the apply runner when it changes, and state keeps only its hash here.
resource "terraform_data" "put_redis_url" {
  triggers_replace = [aws_secretsmanager_secret.redis_url.arn, sha256(local.redis_url)]
  provisioner "local-exec" {
    command = "aws secretsmanager put-secret-value --region \"$REGION\" --secret-id \"$ID\" --secret-string \"$VALUE\" >/dev/null"
    environment = {
      REGION = var.region
      ID     = aws_secretsmanager_secret.redis_url.arn
      VALUE  = local.redis_url
    }
  }
}

output "redis_url_arn" {
  # The API task must not start before the value exists.
  value      = aws_secretsmanager_secret.redis_url.arn
  depends_on = [terraform_data.put_redis_url]
}
output "replication_group_id" { value = aws_elasticache_replication_group.this.id }
output "security_group_id" { value = aws_security_group.cache.id }
