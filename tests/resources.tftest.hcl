# Tests for the resources the module plans with different inputs.
#
# Run with: terraform init && terraform test

mock_provider "aws" {
  source = "./tests/mocks"
}

variables {
  name                   = "faith-lutheran-sermons"
  primary_region         = "us-east-2"
  youtube_api_key        = "test-key"
  youtube_channel_handle = "@faithlutherancottonwoodaz7277"
}

run "defaults" {
  command = plan

  assert {
    condition     = !aws_dynamodb_table.youtube_sermons.point_in_time_recovery[0].enabled
    error_message = "PITR must be off when dynamo_pitr_days is 0."
  }

  assert {
    condition     = aws_dynamodb_table.youtube_sermons.name == "faith-lutheran-sermons"
    error_message = "Unexpected table name."
  }

  assert {
    condition     = aws_dynamodb_table.youtube_sermons.hash_key == "videoId" && aws_dynamodb_table.youtube_sermons.deletion_protection_enabled
    error_message = "Table must be keyed on videoId with deletion protection on by default."
  }

  assert {
    condition     = aws_ssm_parameter.youtube_api_key.name == "/faith-lutheran-sermons/youtube-api-key" && aws_ssm_parameter.youtube_api_key.type == "SecureString"
    error_message = "API key must be stored as a SecureString under the module name."
  }

  assert {
    condition     = aws_lambda_function.api_lambda.function_name == "faith-lutheran-sermons-api" && aws_lambda_function.api_lambda.handler == "api.handler"
    error_message = "Unexpected API Lambda name or handler."
  }

  assert {
    condition     = aws_lambda_function.sync_lambda.function_name == "faith-lutheran-sermons-sync" && aws_lambda_function.sync_lambda.handler == "sync.handler"
    error_message = "Unexpected sync Lambda name or handler."
  }

  assert {
    condition     = aws_lambda_function.sync_lambda.environment[0].variables["YOUTUBE_CHANNEL_HANDLE"] == "@faithlutherancottonwoodaz7277"
    error_message = "Sync Lambda must receive the channel handle."
  }

  assert {
    condition     = aws_lambda_function.sync_lambda.environment[0].variables["DEFAULT_MAX_RESULTS"] == "25" && aws_lambda_function.sync_lambda.environment[0].variables["TIME_ZONE"] == "UTC"
    error_message = "Sync Lambda must get the default max results and time zone."
  }

  assert {
    condition     = jsondecode(aws_cloudwatch_event_target.sync_schedule[0].input) == { max_results = 25 }
    error_message = "The schedule must send max_results to the sync Lambda."
  }

  assert {
    condition     = aws_lambda_function.api_lambda.environment[0].variables["REQUIRED_GROUP"] == ""
    error_message = "No group check by default."
  }

  assert {
    condition     = aws_iam_role.api_lambda_role.name == "FaithLutheranSermonsApiLambdaRole" && aws_iam_role.sync_lambda_role.name == "FaithLutheranSermonsSyncLambdaRole"
    error_message = "Unexpected IAM role names."
  }

  assert {
    condition     = aws_iam_role.api_lambda_role.permissions_boundary == null
    error_message = "No permissions boundary by default."
  }

  assert {
    condition     = length(aws_cloudwatch_event_rule.sync_schedule) == 1 && aws_cloudwatch_event_rule.sync_schedule[0].schedule_expression == "cron(0 12 * * ? *)"
    error_message = "Daily sync schedule expected by default."
  }

  assert {
    condition     = length(aws_apigatewayv2_integration.api) == 0 && length(aws_apigatewayv2_route.api) == 0 && length(aws_lambda_permission.api_gateway_lambda_permission) == 0
    error_message = "Nothing should be attached to API Gateway when api_gateway is null."
  }

  assert {
    condition = alltrue([
      aws_dynamodb_table.youtube_sermons.region == "us-east-2",
      aws_lambda_function.api_lambda.region == "us-east-2",
      aws_lambda_function.sync_lambda.region == "us-east-2",
      aws_lambda_function_event_invoke_config.sync_lambda.region == "us-east-2",
      aws_ssm_parameter.youtube_api_key.region == "us-east-2",
      aws_cloudwatch_log_group.api_lambda_log_group.region == "us-east-2",
      aws_cloudwatch_event_rule.sync_schedule[0].region == "us-east-2",
    ])
    error_message = "Regional resources must be created in primary_region."
  }

  assert {
    condition     = aws_lambda_function.api_lambda.tags["terraform:module"] == "cottonwood-faith-lutheran-youtube-sermon-management"
    error_message = "Module tags must be applied."
  }
}

run "api_gateway_with_jwt_authorizer" {
  command = plan

  variables {
    api_gateway = {
      api_id        = "abc123"
      authorizer_id = "auth1"
      execution_arn = "arn:aws:execute-api:us-east-2:123456789012:abc123"
    }
    required_group = "admin"
  }

  assert {
    condition = toset([for route in aws_apigatewayv2_route.api : route.route_key]) == toset([
      "GET /sermons",
      "GET /sermons/{videoId}",
      "PATCH /sermons/{videoId}",
      "POST /sermons/sync",
    ])
    error_message = "Unexpected route keys."
  }

  assert {
    condition     = alltrue([for route in aws_apigatewayv2_route.api : route.authorization_type == "JWT" && route.authorizer_id == "auth1"])
    error_message = "Every route must use the JWT authorizer."
  }

  assert {
    condition     = aws_apigatewayv2_integration.api[0].payload_format_version == "2.0" && aws_apigatewayv2_integration.api[0].integration_type == "AWS_PROXY"
    error_message = "Integration must be a Lambda proxy with payload format 2.0."
  }

  assert {
    condition     = aws_lambda_permission.api_gateway_lambda_permission[0].source_arn == "arn:aws:execute-api:us-east-2:123456789012:abc123/*/*"
    error_message = "Invoke permission must be scoped to the API."
  }

  assert {
    condition     = aws_lambda_function.api_lambda.environment[0].variables["REQUIRED_GROUP"] == "admin"
    error_message = "required_group must reach the Lambda."
  }
}

run "api_gateway_custom_prefix_and_lambda_authorizer" {
  command = plan

  variables {
    api_gateway = {
      api_id               = "abc123"
      authorization_scopes = ["ignored"]
      authorization_type   = "CUSTOM"
      authorizer_id        = "lambda-auth"
      execution_arn        = "arn:aws:execute-api:us-east-2:123456789012:abc123"
      route_prefix         = "/admin"
    }
  }

  assert {
    condition     = aws_apigatewayv2_route.api["list_sermons"].route_key == "GET /admin/sermons" && aws_apigatewayv2_route.api["start_sync"].route_key == "POST /admin/sermons/sync"
    error_message = "Route prefix must be applied."
  }

  assert {
    condition     = aws_apigatewayv2_route.api["list_sermons"].authorizer_id == "lambda-auth" && aws_apigatewayv2_route.api["list_sermons"].authorization_scopes == null
    error_message = "Scopes only apply to JWT authorizers."
  }
}

run "api_gateway_without_auth" {
  command = plan

  variables {
    api_gateway = {
      api_id             = "abc123"
      authorization_type = "NONE"
      authorizer_id      = "ignored"
      execution_arn      = "arn:aws:execute-api:us-east-2:123456789012:abc123"
    }
  }

  assert {
    condition     = aws_apigatewayv2_route.api["start_sync"].authorizer_id == null
    error_message = "NONE must not set an authorizer."
  }
}

run "custom_sync_count_and_time_zone" {
  command = plan

  variables {
    sync_max_results = 100
    time_zone        = "America/Phoenix"
  }

  assert {
    condition     = jsondecode(aws_cloudwatch_event_target.sync_schedule[0].input) == { max_results = 100 }
    error_message = "The schedule must send the configured max_results."
  }

  assert {
    condition     = aws_lambda_function.sync_lambda.environment[0].variables["DEFAULT_MAX_RESULTS"] == "100" && aws_lambda_function.sync_lambda.environment[0].variables["TIME_ZONE"] == "America/Phoenix"
    error_message = "Sync Lambda must get the configured max results and time zone."
  }
}

run "schedule_disabled" {
  command = plan

  variables {
    sync_schedule_expression = null
  }

  assert {
    condition     = length(aws_cloudwatch_event_rule.sync_schedule) == 0 && length(aws_cloudwatch_event_target.sync_schedule) == 0 && length(aws_lambda_permission.sync_schedule_lambda_permission) == 0
    error_message = "No schedule resources when the schedule is null."
  }
}

run "permissions_boundary" {
  command = plan

  variables {
    permissions_boundary_arn = "arn:aws:iam::123456789012:policy/AccountPermissionsBoundaryPolicy"
  }

  assert {
    condition     = aws_iam_role.api_lambda_role.permissions_boundary == "arn:aws:iam::123456789012:policy/AccountPermissionsBoundaryPolicy" && aws_iam_role.sync_lambda_role.permissions_boundary == "arn:aws:iam::123456789012:policy/AccountPermissionsBoundaryPolicy"
    error_message = "Both roles must get the permissions boundary."
  }
}

run "pitr_enabled" {
  command = plan

  variables {
    dynamo_pitr_days = 35
  }

  assert {
    condition     = aws_dynamodb_table.youtube_sermons.point_in_time_recovery[0].enabled && aws_dynamodb_table.youtube_sermons.point_in_time_recovery[0].recovery_period_in_days == 35
    error_message = "PITR must be on with the requested retention."
  }
}
