output "api_lambda_function_arn" {
  description = "ARN of the admin API Lambda."
  value       = aws_lambda_function.api_lambda.arn
}

output "api_lambda_function_name" {
  description = "Name of the admin API Lambda. Grant API Gateway lambda:InvokeFunction on it if you attach it yourself."
  value       = aws_lambda_function.api_lambda.function_name
}

output "api_lambda_invoke_arn" {
  description = "Invoke ARN of the admin API Lambda, for an API Gateway integration_uri (use payload format 2.0)."
  value       = aws_lambda_function.api_lambda.invoke_arn
}

output "api_route_keys" {
  description = "Map of the API Gateway route keys created on var.api_gateway; empty when it is null."
  value       = local.api_route_keys
}

output "sync_lambda_function_arn" {
  description = "ARN of the YouTube sync Lambda."
  value       = aws_lambda_function.sync_lambda.arn
}

output "sync_lambda_function_name" {
  description = "Name of the YouTube sync Lambda. Invoke it to sync immediately."
  value       = aws_lambda_function.sync_lambda.function_name
}

output "table_arn" {
  description = "ARN of the DynamoDB sermons table. Grant the website build dynamodb:Scan on it to read the records."
  value       = aws_dynamodb_table.youtube_sermons.arn
}

output "table_name" {
  description = "Name of the DynamoDB sermons table."
  value       = aws_dynamodb_table.youtube_sermons.name
}

output "youtube_api_key_parameter_name" {
  description = "Name of the SSM SecureString parameter holding the YouTube API key."
  value       = aws_ssm_parameter.youtube_api_key.name
}
