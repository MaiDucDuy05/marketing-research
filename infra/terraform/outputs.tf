output "instance_id" {
  description = "EC2 instance ID"
  value       = aws_instance.app.id
}

output "public_ip" {
  description = "Auto-assigned public IPv4 of EC2 (note: changes if instance is stopped/started)"
  value       = aws_instance.app.public_ip
}

output "app_url" {
  description = "Application URL"
  value       = var.domain_name != "" ? "https://${var.domain_name}" : "http://${aws_instance.app.public_ip}"
}

output "s3_bucket_name" {
  description = "Private S3 bucket for DB dump and prebuilt frontend bundle"
  value       = aws_s3_bucket.artifacts.bucket
}

output "ssm_connect_command" {
  description = "Connect to EC2 without opening port 22"
  value       = "aws ssm start-session --target ${aws_instance.app.id} --region ${var.aws_region}"
}

output "ssm_sync_command" {
  description = "Run sync-and-start.sh on EC2 after uploading DB dump & frontend bundle"
  value       = "aws ssm send-command --instance-ids ${aws_instance.app.id} --region ${var.aws_region} --document-name AWS-RunShellScript --parameters 'commands=[\"sudo /opt/app/sync-and-start.sh\"]'"
}

output "stop_instance_command" {
  description = "Stop EC2 when not demoing to save hours/cost"
  value       = "aws ec2 stop-instances --instance-ids ${aws_instance.app.id} --region ${var.aws_region}"
}
