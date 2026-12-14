# GitHub Actions authenticate with OIDC (no long-lived AWS keys). Each role trusts one GitHub
# environment of this repository only:
#   production -> cd.yml          (publish the SPA, record image digests, run the deploy document)
#   infra      -> infra-power.yml (switch the compute layer on/off; requires the owner's approval)

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  github_oidc = "token.actions.githubusercontent.com"
  # GitHub now issues immutable subjects (owner@id/repo@id) and survives renames with them; the
  # name-only form is kept for repositories that still use the classic claim
  github_owner = split("/", var.github_repository)[0]
  github_repo  = split("/", var.github_repository)[1]
  github_subject_prefixes = [
    "repo:${var.github_repository}",
    "repo:${local.github_owner}@${var.github_owner_id}/${local.github_repo}@${var.github_repository_id}"
  ]
}

data "aws_iam_policy_document" "github_trust" {
  for_each = toset(["production", "infra"])

  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.github_oidc}:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.github_oidc}:sub"
      values   = [for prefix in local.github_subject_prefixes : "${prefix}:environment:${each.key}"]
    }
  }
}

# ---------------------------------------------------------------------------------------------
# CD role
# ---------------------------------------------------------------------------------------------

resource "aws_iam_role" "github_cd" {
  name                 = "${local.name}-github-cd"
  assume_role_policy   = data.aws_iam_policy_document.github_trust["production"].json
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "github_cd" {
  name = "deploy"
  role = aws_iam_role.github_cd.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ListSpaBucket"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.spa.arn
      },
      {
        Sid      = "SyncSpaObjects"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.spa.arn}/*"
      },
      {
        Sid      = "InvalidateCdn"
        Effect   = "Allow"
        Action   = "cloudfront:CreateInvalidation"
        Resource = aws_cloudfront_distribution.main.arn
      },
      {
        Sid      = "RecordImageDigests"
        Effect   = "Allow"
        Action   = "ssm:PutParameter"
        Resource = [for parameter in aws_ssm_parameter.image : parameter.arn]
      },
      {
        Sid      = "RunDeployDocument"
        Effect   = "Allow"
        Action   = "ssm:SendCommand"
        Resource = aws_ssm_document.deploy.arn
      },
      {
        Sid      = "OnApiInstanceOnly"
        Effect   = "Allow"
        Action   = "ssm:SendCommand"
        Resource = "arn:aws:ec2:${var.region}:${local.account_id}:instance/*"
        Condition = {
          StringEquals = { "ssm:resourceTag/Project" = local.name, "ssm:resourceTag/Role" = "api" }
        }
      },
      {
        # No resource-level permissions for these
        Sid      = "FollowDeploy"
        Effect   = "Allow"
        Action   = ["ssm:GetCommandInvocation", "ec2:DescribeInstances"]
        Resource = "*"
      }
    ]
  })
}

# ---------------------------------------------------------------------------------------------
# Power role: reads everything Terraform refreshes (except the gateway keys, which Terraform never
# manages), writes only what the switch creates/destroys
# ---------------------------------------------------------------------------------------------

resource "aws_iam_role" "github_power" {
  name                 = "${local.name}-github-power"
  assume_role_policy   = data.aws_iam_policy_document.github_trust["infra"].json
  max_session_duration = 3600
}

resource "aws_iam_role_policy_attachment" "github_power_read" {
  role       = aws_iam_role.github_power.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

resource "aws_iam_role_policy" "github_power" {
  name = "power-switch"
  role = aws_iam_role.github_power.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # ReadOnlyAccess would let the role decrypt every SecureString parameter
        Sid      = "NoGatewayKeys"
        Effect   = "Deny"
        Action   = ["ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath"]
        Resource = "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}/payment-gateway/*"
      },
      {
        Sid    = "TerraformState"
        Effect = "Allow"
        Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = [
          "arn:aws:s3:::${local.name}-tfstate-${local.account_id}/kiosko-checkout/terraform.tfstate",
          "arn:aws:s3:::${local.name}-tfstate-${local.account_id}/kiosko-checkout/terraform.tfstate.tflock"
        ]
      },
      {
        Sid    = "ComputeLayerEc2"
        Effect = "Allow"
        Action = [
          "ec2:RunInstances", "ec2:TerminateInstances", "ec2:ModifyInstanceAttribute",
          "ec2:ModifyInstanceMetadataOptions", "ec2:CreateTags", "ec2:DeleteTags",
          "ec2:CreateSecurityGroup", "ec2:DeleteSecurityGroup",
          "ec2:AuthorizeSecurityGroupIngress", "ec2:AuthorizeSecurityGroupEgress",
          "ec2:RevokeSecurityGroupIngress", "ec2:RevokeSecurityGroupEgress",
          "ec2:ModifySecurityGroupRules", "ec2:UpdateSecurityGroupRuleDescriptionsIngress",
          "ec2:UpdateSecurityGroupRuleDescriptionsEgress"
        ]
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestedRegion" = var.region } }
      },
      {
        Sid    = "ComputeLayerRds"
        Effect = "Allow"
        Action = [
          "rds:CreateDBInstance", "rds:DeleteDBInstance", "rds:ModifyDBInstance",
          "rds:AddTagsToResource", "rds:RemoveTagsFromResource"
        ]
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestedRegion" = var.region } }
      },
      {
        Sid    = "ComputeLayerParameter"
        Effect = "Allow"
        Action = [
          "ssm:PutParameter", "ssm:DeleteParameter", "ssm:AddTagsToResource",
          "ssm:RemoveTagsFromResource"
        ]
        Resource = "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}/database/host"
      },
      {
        Sid      = "PassInstanceRole"
        Effect   = "Allow"
        Action   = "iam:PassRole"
        Resource = aws_iam_role.api_instance.arn
        Condition = {
          StringEquals = { "iam:PassedToService" = "ec2.amazonaws.com" }
        }
      },
      {
        Sid      = "SwitchApiOrigin"
        Effect   = "Allow"
        Action   = ["cloudfront:UpdateDistribution", "cloudfront:TagResource"]
        Resource = aws_cloudfront_distribution.main.arn
      }
    ]
  })
}
