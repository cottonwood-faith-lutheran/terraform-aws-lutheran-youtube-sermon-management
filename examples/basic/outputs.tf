output "admin_api_endpoint" {
  description = "Base URL of the admin API."
  value       = aws_apigatewayv2_api.admin.api_endpoint
}

output "route_keys" {
  description = "Routes the module added."
  value       = module.sermons.api_route_keys
}

output "table_name" {
  description = "DynamoDB videos table."
  value       = module.sermons.table_name
}
