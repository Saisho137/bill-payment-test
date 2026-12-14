variable "compute_enabled" {
  description = "Power switch: true creates the EC2 instance and the RDS database, false destroys them. No default, so no apply can switch the demo off by omission."
  type        = bool
}

variable "payment_gateway_origin" {
  description = "Origin (scheme + host) the browser tokenizes cards against; the SPA's CSP allows it in connect-src."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^https://[a-z0-9.-]+$", var.payment_gateway_origin))
    error_message = "Must be an https origin without path or trailing slash."
  }
}

variable "region" {
  description = "AWS Region for every regional resource."
  type        = string
  default     = "us-east-1"
}

variable "github_repository" {
  description = "owner/name of the repository whose workflows assume the deploy roles (OIDC)."
  type        = string
  default     = "Saisho137/kiosko-checkout"
}

variable "github_owner_id" {
  description = "Numeric id of the repository owner: GitHub's immutable OIDC subjects include it."
  type        = string
  default     = "99408718"
}

variable "github_repository_id" {
  description = "Numeric id of the repository: GitHub's immutable OIDC subjects include it."
  type        = string
  default     = "1490608324"
}

variable "availability_zone" {
  description = "AZ of the API instance and the database (same AZ: no cross-AZ traffic)."
  type        = string
  default     = "us-east-1a"
}

variable "instance_type" {
  description = "API instance type."
  type        = string
  default     = "t3.micro"
}

variable "db_instance_class" {
  description = "RDS instance class."
  type        = string
  default     = "db.t4g.micro"
}
