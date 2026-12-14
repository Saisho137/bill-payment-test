#!/bin/sh
# Creates the GitHub environments the workflows use and fills them from the Terraform outputs and
# the local env files. Values that contain the gateway's host go in as secrets (masked in logs).
#   production: cd.yml, main branch only
#   infra:      infra-power.yml, main branch only, the repository owner must approve each run
# Usage: AWS_PROFILE=kiosko-checkout sh scripts/infra/github-environments.sh
set -eu

REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
OWNER_ID=$(gh api "repos/$REPO" --jq .owner.id)
out() { terraform -chdir=infra output -raw "$1"; }
env_value() { sed -n "s/^$2=//p" "$1" | tail -n 1; }

DOMAIN=$(out app_url | sed 's#^https://##')
GATEWAY_URL=$(env_value frontend/.env.local VITE_PAYMENT_GATEWAY_URL)
GATEWAY_PUBLIC_KEY=$(env_value frontend/.env.local VITE_PAYMENT_GATEWAY_PUBLIC_KEY)
GATEWAY_ORIGIN=$(sed -n 's/^payment_gateway_origin *= *"\(.*\)"/\1/p' infra/terraform.tfvars)
STATE_BUCKET=$(sed -n 's/^bucket *= *"\(.*\)"/\1/p' infra/backend.hcl)

# A missing key would otherwise be stored as an empty secret
for value in "$DOMAIN" "$GATEWAY_URL" "$GATEWAY_PUBLIC_KEY" "$GATEWAY_ORIGIN" "$STATE_BUCKET"; do
  if [ -z "$value" ]; then
    echo "Missing a value: check frontend/.env.local, infra/terraform.tfvars and infra/backend.hcl" >&2
    exit 1
  fi
done

environment() {
  name=$1
  reviewers=$2
  printf '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true},"reviewers":%s}' \
    "$reviewers" | gh api --method PUT "repos/$REPO/environments/$name" --input - > /dev/null
  gh api --method POST "repos/$REPO/environments/$name/deployment-branch-policies" \
    -f name=main -f type=branch > /dev/null 2>&1 || true
}

environment production '[]'
gh variable set AWS_REGION --env production --body us-east-1
gh variable set AWS_CD_ROLE_ARN --env production --body "$(out github_cd_role_arn)"
gh variable set SPA_BUCKET --env production --body "$(out spa_bucket)"
gh variable set CLOUDFRONT_DISTRIBUTION_ID --env production --body "$(out cloudfront_distribution_id)"
gh variable set CLOUDFRONT_DOMAIN --env production --body "$DOMAIN"
gh secret set VITE_PAYMENT_GATEWAY_URL --env production --body "$GATEWAY_URL"
gh secret set VITE_PAYMENT_GATEWAY_PUBLIC_KEY --env production --body "$GATEWAY_PUBLIC_KEY"

environment infra "[{\"type\":\"User\",\"id\":$OWNER_ID}]"
gh variable set AWS_REGION --env infra --body us-east-1
gh variable set AWS_POWER_ROLE_ARN --env infra --body "$(out github_power_role_arn)"
gh variable set TF_STATE_BUCKET --env infra --body "$STATE_BUCKET"
gh variable set CLOUDFRONT_DOMAIN --env infra --body "$DOMAIN"
gh secret set PAYMENT_GATEWAY_ORIGIN --env infra --body "$GATEWAY_ORIGIN"

echo "Environments production and infra are ready in $REPO"
