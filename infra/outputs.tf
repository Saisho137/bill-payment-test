output "compute_enabled" {
  value = var.compute_enabled
}

output "app_url" {
  value = "https://${aws_cloudfront_distribution.main.domain_name}"
}

output "swagger_url" {
  value = "https://${aws_cloudfront_distribution.main.domain_name}/api/docs"
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.main.id
}

output "spa_bucket" {
  value = aws_s3_bucket.spa.bucket
}

output "github_cd_role_arn" {
  value = aws_iam_role.github_cd.arn
}

output "github_power_role_arn" {
  value = aws_iam_role.github_power.arn
}

output "deploy_document" {
  value = aws_ssm_document.deploy.name
}

output "api_instance_id" {
  value = var.compute_enabled ? module.compute[0].instance_id : null
}
