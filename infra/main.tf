# Fixed layer: everything here survives `compute_enabled = false` and costs ~USD 0 at rest.
# The toggleable layer (EC2 + RDS + their security groups) lives in modules/compute.

locals {
  name       = "kiosko-checkout"
  ssm_prefix = "/${local.name}"
  account_id = data.aws_caller_identity.current.account_id
  db_name    = "kiosko"
  db_user    = "kiosko"
}

data "aws_caller_identity" "current" {}

data "aws_vpc" "default" {
  default = true
}

# RDS needs a subnet group spanning two AZs even for a single-AZ instance
data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
  filter {
    name   = "availability-zone"
    values = formatlist("${var.region}%s", ["a", "b", "c"])
  }
}

data "aws_subnet" "api" {
  vpc_id            = data.aws_vpc.default.id
  availability_zone = var.availability_zone
  default_for_az    = true
}

# ---------------------------------------------------------------------------------------------
# Secrets and deploy pointers (SSM Parameter Store: free standard tier, KMS aws/ssm key)
# The payment gateway keys are NOT managed here: scripts/infra/put-gateway-secrets.sh writes them
# out of band, so they never land in the Terraform state.
# ---------------------------------------------------------------------------------------------

resource "random_password" "origin_verify" {
  length  = 48
  special = false
}

resource "random_password" "session" {
  length  = 48
  special = false
}

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "aws_ssm_parameter" "origin_verify" {
  name  = "${local.ssm_prefix}/secrets/origin-verify"
  type  = "SecureString"
  value = random_password.origin_verify.result
}

resource "aws_ssm_parameter" "session" {
  name  = "${local.ssm_prefix}/secrets/session"
  type  = "SecureString"
  value = random_password.session.result
}

resource "aws_ssm_parameter" "db_password" {
  name  = "${local.ssm_prefix}/database/password"
  type  = "SecureString"
  value = random_password.db.result
}

# Image references (by digest) of the last deploy: the CD writes them, a fresh instance reads them
resource "aws_ssm_parameter" "image" {
  for_each = toset(["api", "migrator"])

  name  = "${local.ssm_prefix}/images/${each.key}"
  type  = "String"
  value = "none"

  lifecycle {
    ignore_changes = [value]
  }
}

# ---------------------------------------------------------------------------------------------
# Logs (7 days)
# ---------------------------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "api" {
  name              = "/${local.name}/api"
  retention_in_days = 7
}

# Created before the database so RDS exports into it with this retention instead of "never expire"
resource "aws_cloudwatch_log_group" "db" {
  name              = "/aws/rds/instance/${local.name}-db/postgresql"
  retention_in_days = 7
}

# ---------------------------------------------------------------------------------------------
# Instance role: SSM (Session Manager, Run Command), its own parameters, its log group
# ---------------------------------------------------------------------------------------------

resource "aws_iam_role" "api_instance" {
  name = "${local.name}-api-instance"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "aws:SourceAccount" = local.account_id } }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "api_instance_ssm" {
  role       = aws_iam_role.api_instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "api_instance" {
  name = "runtime"
  role = aws_iam_role.api_instance.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadOwnParameters"
        Effect   = "Allow"
        Action   = ["ssm:GetParameter", "ssm:GetParameters"]
        Resource = "arn:aws:ssm:${var.region}:${local.account_id}:parameter${local.ssm_prefix}/*"
      },
      {
        Sid      = "ShipContainerLogs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.api.arn}:*"
      }
    ]
  })
}

resource "aws_iam_instance_profile" "api" {
  name = "${local.name}-api"
  role = aws_iam_role.api_instance.name
}

# ---------------------------------------------------------------------------------------------
# Database settings that do not cost anything and outlive the instance
# ---------------------------------------------------------------------------------------------

resource "aws_db_subnet_group" "db" {
  name       = "${local.name}-db"
  subnet_ids = data.aws_subnets.default.ids
}

resource "aws_db_parameter_group" "db" {
  name   = "${local.name}-postgres18"
  family = "postgres18"

  # Static on the RDS side: AWS records it as pending-reboot (a fresh instance starts with it)
  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }

  # Slow statements end up in the exported log
  parameter {
    name  = "log_min_duration_statement"
    value = "500"
  }
}

# ---------------------------------------------------------------------------------------------
# Deploy command: the CD may only run this document, never arbitrary shell
# ---------------------------------------------------------------------------------------------

resource "aws_ssm_document" "deploy" {
  name          = "${local.name}-deploy"
  document_type = "Command"
  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Pull the images recorded in SSM, run the migrator and restart the API"
    mainSteps = [{
      action = "aws:runShellScript"
      name   = "deploy"
      inputs = {
        timeoutSeconds = "600"
        runCommand     = ["/opt/kiosko/deploy.sh"]
      }
    }]
  })
}

# ---------------------------------------------------------------------------------------------
# Toggleable layer
# ---------------------------------------------------------------------------------------------

module "compute" {
  source = "./modules/compute"
  count  = var.compute_enabled ? 1 : 0

  name                  = local.name
  region                = var.region
  ssm_prefix            = local.ssm_prefix
  vpc_id                = data.aws_vpc.default.id
  subnet_id             = data.aws_subnet.api.id
  availability_zone     = var.availability_zone
  instance_type         = var.instance_type
  instance_profile_name = aws_iam_instance_profile.api.name
  api_log_group         = aws_cloudwatch_log_group.api.name
  db_instance_class     = var.db_instance_class
  db_name               = local.db_name
  db_user               = local.db_user
  db_password           = random_password.db.result
  db_subnet_group       = aws_db_subnet_group.db.name
  db_parameter_group    = aws_db_parameter_group.db.name

  depends_on = [aws_cloudwatch_log_group.db, aws_iam_role_policy.api_instance]
}
