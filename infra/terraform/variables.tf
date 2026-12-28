variable "aws_region" {
  description = "AWS region (ap-southeast-1 = Singapore, lowest latency to Vietnam)"
  type        = string
  default     = "ap-southeast-1"
}

variable "project_name" {
  description = "Prefix used for AWS resource names and tags"
  type        = string
  default     = "ninhbinh-mr"
}

variable "instance_type" {
  description = "EC2 instance type (t3.micro is AWS 12-month Free Tier eligible)"
  type        = string
  default     = "t3.micro"
}

variable "root_volume_gb" {
  description = "Root EBS gp3 volume size in GB (14 GB keeps total 16+14=30 GB within AWS Free Tier alongside hanzi-srs-mvp)"
  type        = number
  default     = 14
}

variable "repo_url" {
  description = "Git repository URL cloned by EC2 on bootstrap"
  type        = string
  default     = "https://github.com/MaiDucDuy05/marketing-research.git"
}

variable "repo_branch" {
  description = "Git branch to deploy"
  type        = string
  default     = "main"
}

variable "domain_name" {
  description = "Optional domain (e.g. ninhbinh.duckdns.org) for automatic HTTPS via Caddy; leave empty for HTTP on public IP"
  type        = string
  default     = ""
}

variable "ssh_allowed_cidr" {
  description = "Optional CIDR allowed on port 22 (e.g. 1.2.3.4/32). Leave empty to disable SSH and use AWS SSM Session Manager."
  type        = string
  default     = ""
}

variable "postgres_user" {
  description = "PostgreSQL application username"
  type        = string
  default     = "mr_user"
}

variable "postgres_db" {
  description = "PostgreSQL database name"
  type        = string
  default     = "ninhbinh_mr"
}

variable "postgres_password" {
  description = "Strong PostgreSQL password for production"
  type        = string
  sensitive   = true
}

variable "wemap_token" {
  description = "WeMap SDK token passed to backend (frontend build uses local .env)"
  type        = string
  default     = ""
  sensitive   = true
}

variable "llm_provider" {
  description = "Optional LLM provider override: gemini | bedrock | openai | empty for auto"
  type        = string
  default     = ""
}

variable "llm_model" {
  description = "Optional LLM model name override"
  type        = string
  default     = ""
}

variable "gemini_api_key" {
  description = "Optional Gemini API key for AI Copilot"
  type        = string
  default     = ""
  sensitive   = true
}

variable "bedrock_api_key" {
  description = "Optional AWS Bedrock API key for AI Copilot"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openai_api_key" {
  description = "Optional OpenAI-compatible API key for AI Copilot"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openai_base_url" {
  description = "Optional OpenAI-compatible base URL"
  type        = string
  default     = ""
}

variable "cors_origin" {
  description = "Optional comma-separated CORS_ORIGIN list (leave empty when Caddy serves same-origin)"
  type        = string
  default     = ""
}

variable "bucket_force_destroy" {
  description = "Allow terraform destroy to delete the artifacts S3 bucket even when dump files exist"
  type        = bool
  default     = true
}

variable "internal_admin_user" {
  description = "Initial admin username for /internal portal"
  type        = string
  default     = "admin"
}

variable "internal_admin_password" {
  description = "Strong password for /internal portal login (alphanumeric + -_)"
  type        = string
  default     = ""
  sensitive   = true
}

variable "internal_session_secret" {
  description = "Random secret used to sign HttpOnly session cookies for /internal"
  type        = string
  default     = ""
  sensitive   = true
}
