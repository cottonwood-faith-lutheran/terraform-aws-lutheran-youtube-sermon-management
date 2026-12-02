# ---------------------------------------------------------------------------
# YouTube Data API key, read by the sync Lambda at runtime.
# Written with a write-only argument, so the key never lands in Terraform state.
# Bump youtube_api_key_version to push a new key.
# ---------------------------------------------------------------------------
resource "aws_ssm_parameter" "youtube_api_key" {
  region           = var.primary_region
  description      = "YouTube Data API v3 key for the ${var.name} sermon sync."
  name             = "/${var.name}/youtube-api-key"
  type             = "SecureString"
  value_wo         = var.youtube_api_key
  value_wo_version = var.youtube_api_key_version
  tags = merge(
    {
      "Name" = "/${var.name}/youtube-api-key"
    },
    local.common_tags
  )
}
