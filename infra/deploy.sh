#!/bin/bash
# Deploys the Footbridge exercise app to your AWS account (region in region.txt).
# Run this in AWS CloudShell from the unzipped deploy bundle:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
export CDK_DISABLE_CLI_TELEMETRY=true
CDK="npx -y aws-cdk@2.1149.0"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REGION=$(cat region.txt)
echo "Deploying to AWS account $ACCOUNT in $REGION…"
$CDK bootstrap "aws://$ACCOUNT/$REGION"
$CDK deploy --app ./cdk.out --require-approval never --outputs-file outputs.json
echo
echo "=== Done. Send these lines to Claude: ==="
cat outputs.json
