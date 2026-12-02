/**
 * # Basic example
 *
 * A sermons table and YouTube sync, with the admin API attached to an HTTP API that uses a
 * Cognito JWT authorizer, under `/api` (`GET /api/sermons`, ...). In practice the API and
 * authorizer live in another module.
 *
 * ```bash
 * terraform init
 * terraform apply -var-file=example.tfvars
 * ```
 */
provider "aws" {
  region = "us-east-2"
}

variable "youtube_api_key" {
  description = "YouTube Data API v3 key (e.g. from a GitHub secret)."
  ephemeral   = true
  sensitive   = true
  type        = string
}

variable "cognito_user_pool_client_id" {
  description = "App client ID of the admin site's Cognito user pool."
  type        = string
}

variable "cognito_user_pool_endpoint" {
  description = "Issuer URL of the Cognito user pool, e.g. https://cognito-idp.us-east-2.amazonaws.com/us-east-2_XXXXXXXXX."
  type        = string
}

resource "aws_apigatewayv2_api" "admin" {
  name          = "faith-lutheran-admin"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.admin.id
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  name             = "cognito"

  jwt_configuration {
    audience = [var.cognito_user_pool_client_id]
    issuer   = var.cognito_user_pool_endpoint
  }
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.admin.id
  auto_deploy = true
  name        = "$default"
}

module "sermons" {
  source = "../.."

  api_gateway = {
    api_id        = aws_apigatewayv2_api.admin.id
    authorizer_id = aws_apigatewayv2_authorizer.cognito.id
    execution_arn = aws_apigatewayv2_api.admin.execution_arn
    route_prefix  = "/api"
  }
  name                   = "faith-lutheran-sermons"
  primary_region         = "us-east-2"
  required_group         = "admin"
  sync_max_results       = 25
  time_zone              = "America/Phoenix"
  youtube_api_key        = var.youtube_api_key
  youtube_channel_handle = "@faithlutherancottonwoodaz7277"
}
