output "api_origin_domain" {
  description = "Public DNS name CloudFront uses as the API origin"
  value       = aws_instance.api.public_dns
}

output "instance_id" {
  value = aws_instance.api.id
}

output "db_address" {
  value = aws_db_instance.db.address
}
