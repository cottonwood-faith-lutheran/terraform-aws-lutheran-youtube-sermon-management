# ---------------------------------------------------------------------------
# Lambdas: ES module bundles built from lambda/src by CI and committed at
# lambda/dist/*.mjs, so consumers of the module need no Node toolchain.
# ---------------------------------------------------------------------------
data "archive_file" "api_lambda" {
  type        = "zip"
  source_file = "${path.module}/lambda/dist/api.mjs"
  output_path = "${path.module}/lambda/dist/api.zip"
  # Same zip (and so the same source_code_hash) on every machine, regardless
  # of the file permissions the checkout ended up with.
  output_file_mode = "0644"
}

data "archive_file" "sync_lambda" {
  type             = "zip"
  source_file      = "${path.module}/lambda/dist/sync.mjs"
  output_path      = "${path.module}/lambda/dist/sync.zip"
  output_file_mode = "0644"
}

## Admin API: list, read and edit sermon records; start a sync.
resource "aws_lambda_function" "api_lambda" {
  region           = var.primary_region
  depends_on       = [aws_iam_role_policy.api_lambda_role_policy]
  function_name    = "${var.name}-api"
  description      = "Admin API for the ${var.name} sermons table."
  role             = aws_iam_role.api_lambda_role.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "api.handler"
  filename         = data.archive_file.api_lambda.output_path
  source_code_hash = data.archive_file.api_lambda.output_base64sha256
  memory_size      = 256
  # API Gateway HTTP APIs wait at most 30 seconds for an integration.
  timeout = 25
  tags = merge(
    {
      "Name" = "${var.name}-api"
    },
    local.common_tags
  )

  environment {
    variables = {
      REQUIRED_GROUP     = var.required_group != null ? var.required_group : ""
      SERMONS_TABLE      = aws_dynamodb_table.youtube_sermons.name
      SYNC_FUNCTION_NAME = aws_lambda_function.sync_lambda.function_name
    }
  }

  logging_config {
    application_log_level = var.lambda_application_log_level
    log_format            = "JSON"
    log_group             = aws_cloudwatch_log_group.api_lambda_log_group.name
    system_log_level      = var.lambda_system_log_level
  }
}

## YouTube sync: adds the channel's newest uploads to the sermons table as unpublished records.
resource "aws_lambda_function" "sync_lambda" {
  region           = var.primary_region
  depends_on       = [aws_iam_role_policy.sync_lambda_role_policy]
  function_name    = "${var.name}-sync"
  description      = "Adds new ${var.youtube_channel_handle} YouTube uploads to the ${var.name} sermons table."
  role             = aws_iam_role.sync_lambda_role.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "sync.handler"
  filename         = data.archive_file.sync_lambda.output_path
  source_code_hash = data.archive_file.sync_lambda.output_base64sha256
  memory_size      = 256
  # Inserts only happen when the videoId is new, so overlapping runs are harmless.
  timeout = 300
  tags = merge(
    {
      "Name" = "${var.name}-sync"
    },
    local.common_tags
  )

  environment {
    variables = {
      DEFAULT_MAX_RESULTS       = tostring(var.sync_max_results)
      SERMONS_TABLE             = aws_dynamodb_table.youtube_sermons.name
      TIME_ZONE                 = var.time_zone
      YOUTUBE_API_KEY_PARAMETER = aws_ssm_parameter.youtube_api_key.name
      YOUTUBE_CHANNEL_HANDLE    = var.youtube_channel_handle
    }
  }

  logging_config {
    application_log_level = var.lambda_application_log_level
    log_format            = "JSON"
    log_group             = aws_cloudwatch_log_group.sync_lambda_log_group.name
    system_log_level      = var.lambda_system_log_level
  }
}

## Async invokes (POST /sermons/sync, the schedule) are fire-and-forget: don't retry a
## failed sync immediately -- the next scheduled run will pick up the work.
resource "aws_lambda_function_event_invoke_config" "sync_lambda" {
  region                       = var.primary_region
  function_name                = aws_lambda_function.sync_lambda.function_name
  maximum_event_age_in_seconds = 3600
  maximum_retry_attempts       = 0
}
