# ---------------------------------------------------------------------------
# Scheduled YouTube sync: checks the latest sync_max_results uploads and adds
# any new ones. Set sync_schedule_expression to null to disable it (the API's
# POST /sermons/sync route still works).
# ---------------------------------------------------------------------------
resource "aws_cloudwatch_event_rule" "sync_schedule" {
  region              = var.primary_region
  count               = var.sync_schedule_expression != null ? 1 : 0
  description         = "Adds new ${var.youtube_channel_handle} YouTube uploads to the ${var.name} sermons table."
  name                = "${var.name}-sync"
  schedule_expression = var.sync_schedule_expression
  state               = "ENABLED"
  tags = merge(
    {
      "Name" = "${var.name}-sync"
    },
    local.common_tags
  )
}

resource "aws_cloudwatch_event_target" "sync_schedule" {
  region = var.primary_region
  count  = var.sync_schedule_expression != null ? 1 : 0
  arn    = aws_lambda_function.sync_lambda.arn
  input  = jsonencode({ max_results = var.sync_max_results })
  rule   = aws_cloudwatch_event_rule.sync_schedule[0].name
}

resource "aws_lambda_permission" "sync_schedule_lambda_permission" {
  region        = var.primary_region
  count         = var.sync_schedule_expression != null ? 1 : 0
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.sync_lambda.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.sync_schedule[0].arn
  statement_id  = "AllowEventBridgeInvoke"
}
