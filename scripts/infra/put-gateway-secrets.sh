#!/bin/sh
# Copies the payment gateway sandbox credentials from backend/.env into SSM Parameter Store
# (SecureString). Kept out of Terraform so they never land in the state file.
# Usage: AWS_PROFILE=kiosko-checkout sh scripts/infra/put-gateway-secrets.sh [path/to/.env]
set -eu

ENV_FILE="${1:-backend/.env}"
PREFIX=/kiosko-checkout/payment-gateway
REGION="${AWS_REGION:-us-east-1}"

value_of() {
  # Last assignment wins, like dotenv; surrounding quotes are stripped
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

for pair in BASE_URL:base-url PUBLIC_KEY:public-key PRIVATE_KEY:private-key \
  INTEGRITY_SECRET:integrity-secret; do
  key="PAYMENT_GATEWAY_${pair%%:*}"
  name="$PREFIX/${pair#*:}"
  value=$(value_of "$key")
  if [ -z "$value" ]; then
    echo "Missing $key in $ENV_FILE" >&2
    exit 1
  fi
  aws ssm put-parameter --region "$REGION" --name "$name" --type SecureString \
    --value "$value" --overwrite > /dev/null
  echo "Stored $name"
done
