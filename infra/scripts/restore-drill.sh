#!/usr/bin/env bash
# DR-01: restore drill for a Nhonga database (docs/runbooks/backups-restauro.md).
#
# Restores the latest restorable point of an environment's database into a
# temporary instance, measures how long it takes (RTO) and how old the newest
# data is (RPO), then deletes the temporary instance. The source database is
# never touched.
#
#   infra/scripts/restore-drill.sh staging
#
# Needs: aws CLI v2 with rights on RDS, ECS and CloudWatch Logs; jq.
# Run it from AWS CloudShell or a workstation. It takes 20 to 40 minutes.
set -euo pipefail

ENV="${1:?usage: restore-drill.sh <staging|production>}"
REGION="${AWS_REGION:-af-south-1}"
SRC="nhonga-${ENV}"
NEW="${SRC}-restore-$(date -u +%Y%m%d%H%M)"
CLUSTER="nhonga-${ENV}"
LOG_GROUP="/ecs/nhonga-${ENV}-api"
export AWS_PAGER=""

say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }

cleanup() {
  say "deleting ${NEW}"
  aws rds delete-db-instance --region "$REGION" --db-instance-identifier "$NEW" \
    --skip-final-snapshot --delete-automated-backups >/dev/null 2>&1 || true
}
trap cleanup EXIT

src=$(aws rds describe-db-instances --region "$REGION" --db-instance-identifier "$SRC" \
  --query 'DBInstances[0]')
sg=$(jq -r '.VpcSecurityGroups[0].VpcSecurityGroupId' <<<"$src")
subnet_group=$(jq -r '.DBSubnetGroup.DBSubnetGroupName' <<<"$src")
restorable=$(jq -r '.LatestRestorableTime' <<<"$src")
say "source ${SRC}: latest restorable time ${restorable}"

start=$(date +%s)
aws rds restore-db-instance-to-point-in-time --region "$REGION" \
  --source-db-instance-identifier "$SRC" --target-db-instance-identifier "$NEW" \
  --use-latest-restorable-time --db-instance-class db.t4g.small \
  --no-multi-az --no-publicly-accessible --no-deletion-protection \
  --db-subnet-group-name "$subnet_group" --vpc-security-group-ids "$sg" \
  --tags Key=purpose,Value=restore-drill >/dev/null
say "restore requested as ${NEW}"
until aws rds wait db-instance-available --region "$REGION" --db-instance-identifier "$NEW"; do
  say "still restoring"
done
restore_seconds=$(($(date +%s) - start))
host=$(aws rds describe-db-instances --region "$REGION" --db-instance-identifier "$NEW" \
  --query 'DBInstances[0].Endpoint.Address' --output text)
say "available after ${restore_seconds}s"

# Read the restored data from inside the VPC: one task of the API image, with
# its own DATABASE_URL pointed at the restored host. The password is the same
# (it is a copy) and never leaves the task.
svc=$(aws ecs describe-services --region "$REGION" --cluster "$CLUSTER" --services api \
  --query 'services[0]')
taskdef=$(jq -r '.taskDefinition' <<<"$svc")
net=$(jq -c '{awsvpcConfiguration: .networkConfiguration.awsvpcConfiguration}' <<<"$svc")
check="$(cat "$(dirname "$0")/restore-drill-check.cjs")"
overrides=$(jq -cn --arg host "$host" --arg check "$check" \
  '{containerOverrides:[{name:"api",command:["node","-e",$check],environment:[{name:"RESTORE_HOST",value:$host}]}]}')
task=$(aws ecs run-task --region "$REGION" --cluster "$CLUSTER" --launch-type FARGATE \
  --task-definition "$taskdef" --network-configuration "$net" --overrides "$overrides" \
  --query 'tasks[0].taskArn' --output text)
say "validation task ${task##*/}"
aws ecs wait tasks-stopped --region "$REGION" --cluster "$CLUSTER" --tasks "$task"
exit_code=$(aws ecs describe-tasks --region "$REGION" --cluster "$CLUSTER" --tasks "$task" \
  --query 'tasks[0].containers[0].exitCode' --output text)
sleep 10 # log delivery
result=$(aws logs filter-log-events --region "$REGION" --log-group-name "$LOG_GROUP" \
  --filter-pattern restore_drill --start-time "$((start * 1000))" \
  --query 'events[].message' --output text)

total_seconds=$(($(date +%s) - start))
echo
echo "Restore drill, ${ENV}, $(date -u +%Y-%m-%d)"
echo "  restorable point : ${restorable}"
echo "  instance ready   : ${restore_seconds}s"
echo "  data verified    : ${total_seconds}s (validation exit code ${exit_code})"
echo "  ${result}"
echo "Record this in docs/runbooks/registo-ensaios.md."
[ "$exit_code" = "0" ]
