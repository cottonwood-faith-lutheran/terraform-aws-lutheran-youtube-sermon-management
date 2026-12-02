# ---------------------------------------------------------------------------
# Sermons table: one item per YouTube video, partition key "videoId".
# The sync adds new videos with publish = false; staff fill in the rest
# (recorded_date, readings, preacher, ...) and set publish = true.
# ---------------------------------------------------------------------------
resource "aws_dynamodb_table" "youtube_sermons" {
  region                      = var.primary_region
  billing_mode                = "PAY_PER_REQUEST"
  deletion_protection_enabled = var.table_deletion_protection
  hash_key                    = "videoId"
  name                        = var.name

  tags = merge(
    {
      "Name" = var.name
    },
    local.common_tags
  )

  attribute {
    name = "videoId"
    type = "S"
  }

  # AWS only accepts 1-35 days, so 0 turns PITR off instead of being sent.
  point_in_time_recovery {
    enabled                 = var.dynamo_pitr_days > 0
    recovery_period_in_days = var.dynamo_pitr_days > 0 ? var.dynamo_pitr_days : null
  }

  server_side_encryption {
    enabled = true
  }

}
