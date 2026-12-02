# lambda cloudwatch log groups
resource "aws_cloudwatch_log_group" "api_lambda_log_group" {
  region            = var.primary_region
  name              = "/aws/lambda/${var.name}-api"
  retention_in_days = var.log_retention_days
  tags = merge(
    {
      "Name" = "/aws/lambda/${var.name}-api"
    },
    local.common_tags
  )
}

resource "aws_cloudwatch_log_group" "sync_lambda_log_group" {
  region            = var.primary_region
  name              = "/aws/lambda/${var.name}-sync"
  retention_in_days = var.log_retention_days
  tags = merge(
    {
      "Name" = "/aws/lambda/${var.name}-sync"
    },
    local.common_tags
  )
}
