# Toggleable layer: everything that costs money by the hour. Created by `compute_enabled = true`,
# destroyed (data included, no snapshot) by `compute_enabled = false`.

terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

# ---------------------------------------------------------------------------------------------
# Security groups: CloudFront -> API :80, API -> DB :5432, API -> internet :443 only
# ---------------------------------------------------------------------------------------------

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "api" {
  name        = "${var.name}-api"
  description = "API instance - HTTP from CloudFront only"
  vpc_id      = var.vpc_id
}

resource "aws_security_group" "db" {
  name        = "${var.name}-db"
  description = "PostgreSQL - from the API instance only"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "api_from_cloudfront" {
  security_group_id = aws_security_group.api.id
  description       = "CloudFront origin-facing servers"
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

resource "aws_vpc_security_group_egress_rule" "api_https" {
  security_group_id = aws_security_group.api.id
  description       = "Image registry, payment gateway, AWS APIs, OS packages"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_egress_rule" "api_to_db" {
  security_group_id            = aws_security_group.api.id
  description                  = "PostgreSQL"
  referenced_security_group_id = aws_security_group.db.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_ingress_rule" "db_from_api" {
  security_group_id            = aws_security_group.db.id
  description                  = "API instance"
  referenced_security_group_id = aws_security_group.api.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

# ---------------------------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------------------------

resource "aws_db_instance" "db" {
  identifier     = "${var.name}-db"
  engine         = "postgres"
  engine_version = "18"
  instance_class = var.db_instance_class

  db_name  = var.db_name
  username = var.db_user
  password = var.db_password

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  availability_zone      = var.availability_zone
  db_subnet_group_name   = var.db_subnet_group
  parameter_group_name   = var.db_parameter_group
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  multi_az               = false

  enabled_cloudwatch_logs_exports = ["postgresql"]
  auto_minor_version_upgrade      = true
  apply_immediately               = true

  # Demo data does not survive a power-off (the seed restores catalog and stock): no backups,
  # no final snapshot, and the shortest create/destroy cycle
  backup_retention_period  = 0
  skip_final_snapshot      = true
  deletion_protection      = false
  delete_automated_backups = true
}

resource "aws_ssm_parameter" "db_host" {
  name  = "${var.ssm_prefix}/database/host"
  type  = "String"
  value = aws_db_instance.db.address
}

# ---------------------------------------------------------------------------------------------
# API instance: Amazon Linux 2023 + Docker, no SSH (Session Manager), IMDSv2 with hop limit 1 so
# containers cannot reach the instance credentials
# ---------------------------------------------------------------------------------------------

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "api" {
  ami                    = nonsensitive(data.aws_ssm_parameter.al2023.value)
  instance_type          = var.instance_type
  subnet_id              = var.subnet_id
  vpc_security_group_ids = [aws_security_group.api.id]
  iam_instance_profile   = var.instance_profile_name

  # Default VPC without NAT: the public IPv4 is the instance's only way out
  associate_public_ip_address = true

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = 20
    encrypted             = true
    delete_on_termination = true
  }

  # The AMI is resolved when the instance is created; a newer one must not replace a running demo
  lifecycle {
    ignore_changes = [ami]
  }

  user_data = templatefile("${path.module}/user-data.sh.tftpl", {
    region = var.region
    deploy_script = base64encode(templatefile("${path.module}/deploy.sh.tftpl", {
      region        = var.region
      ssm_prefix    = var.ssm_prefix
      api_log_group = var.api_log_group
      db_name       = var.db_name
      db_user       = var.db_user
    }))
  })
  user_data_replace_on_change = true

  tags = {
    Name = "${var.name}-api"
    Role = "api"
  }

  # The parameter host must exist before the first deploy reads it
  depends_on = [aws_ssm_parameter.db_host]
}
