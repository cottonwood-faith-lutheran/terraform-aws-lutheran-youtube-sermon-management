# ---------------------------------------------------------------------------
# Optional: attach the admin API to an existing API Gateway HTTP API.
# Authentication (the JWT or Lambda authorizer), CORS, stages and domains stay
# with the caller; this only adds the integration, routes and invoke permission.
# Leave var.api_gateway null to wire the api_lambda_* outputs up yourself.
# ---------------------------------------------------------------------------
resource "aws_apigatewayv2_integration" "api" {
  region                 = var.primary_region
  count                  = var.api_gateway != null ? 1 : 0
  api_id                 = var.api_gateway.api_id
  description            = "${var.name} sermon admin API."
  integration_method     = "POST"
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api_lambda.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "api" {
  region               = var.primary_region
  for_each             = local.api_route_keys
  api_id               = var.api_gateway.api_id
  authorization_scopes = var.api_gateway.authorization_type == "JWT" ? var.api_gateway.authorization_scopes : null
  authorization_type   = var.api_gateway.authorization_type
  authorizer_id        = var.api_gateway.authorization_type == "JWT" || var.api_gateway.authorization_type == "CUSTOM" ? var.api_gateway.authorizer_id : null
  route_key            = each.value
  target               = "integrations/${aws_apigatewayv2_integration.api[0].id}"
}

resource "aws_lambda_permission" "api_gateway_lambda_permission" {
  region        = var.primary_region
  count         = var.api_gateway != null ? 1 : 0
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api_lambda.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${var.api_gateway.execution_arn}/*/*"
  statement_id  = "AllowApiGatewayInvoke"
}
