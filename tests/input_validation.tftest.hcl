# Tests for input validations in variables.tf.
#
# Run with: terraform init && terraform test
#
# Each rejected case uses `expect_failures` to assert that the plan fails on that specific
# variable's validation, not on something else.

mock_provider "aws" {
  source = "./tests/mocks"
}

variables {
  name                   = "faith-lutheran-sermons"
  primary_region         = "us-east-2"
  youtube_api_key        = "test-key"
  youtube_channel_handle = "@faithlutherancottonwoodaz7277"
}

# ---------- name ----------

run "uppercase_name_is_rejected" {
  command = plan

  variables {
    name = "Faith-Lutheran"
  }

  expect_failures = [var.name]
}

run "name_ending_in_hyphen_is_rejected" {
  command = plan

  variables {
    name = "faith-lutheran-"
  }

  expect_failures = [var.name]
}

run "long_name_is_rejected" {
  command = plan

  variables {
    name = "a-name-that-is-definitely-longer-than-forty-chars"
  }

  expect_failures = [var.name]
}

# ---------- primary_region ----------

run "invalid_region_is_rejected" {
  command = plan

  variables {
    primary_region = "us-east"
  }

  expect_failures = [var.primary_region]
}

# ---------- youtube ----------

run "blank_api_key_is_rejected" {
  command = plan

  variables {
    youtube_api_key = "   "
  }

  expect_failures = [var.youtube_api_key]
}

run "handle_without_at_is_rejected" {
  command = plan

  variables {
    youtube_channel_handle = "faithlutherancottonwoodaz7277"
  }

  expect_failures = [var.youtube_channel_handle]
}

run "channel_url_is_rejected" {
  command = plan

  variables {
    youtube_channel_handle = "https://www.youtube.com/@faithlutherancottonwoodaz7277"
  }

  expect_failures = [var.youtube_channel_handle]
}

# ---------- api_gateway ----------

run "unknown_authorization_type_is_rejected" {
  command = plan

  variables {
    api_gateway = {
      api_id             = "abc123"
      authorization_type = "COGNITO"
      execution_arn      = "arn:aws:execute-api:us-east-2:123456789012:abc123"
    }
  }

  expect_failures = [var.api_gateway]
}

run "jwt_without_authorizer_is_rejected" {
  command = plan

  variables {
    api_gateway = {
      api_id        = "abc123"
      execution_arn = "arn:aws:execute-api:us-east-2:123456789012:abc123"
    }
  }

  expect_failures = [var.api_gateway]
}

run "route_prefix_with_trailing_slash_is_rejected" {
  command = plan

  variables {
    api_gateway = {
      api_id             = "abc123"
      authorization_type = "AWS_IAM"
      execution_arn      = "arn:aws:execute-api:us-east-2:123456789012:abc123"
      route_prefix       = "/sermons/"
    }
  }

  expect_failures = [var.api_gateway]
}

run "route_prefix_without_leading_slash_is_rejected" {
  command = plan

  variables {
    api_gateway = {
      api_id             = "abc123"
      authorization_type = "AWS_IAM"
      execution_arn      = "arn:aws:execute-api:us-east-2:123456789012:abc123"
      route_prefix       = "sermons"
    }
  }

  expect_failures = [var.api_gateway]
}

# ---------- sync ----------

run "zero_sync_max_results_is_rejected" {
  command = plan

  variables {
    sync_max_results = 0
  }

  expect_failures = [var.sync_max_results]
}

run "too_many_sync_max_results_is_rejected" {
  command = plan

  variables {
    sync_max_results = 501
  }

  expect_failures = [var.sync_max_results]
}

run "fractional_sync_max_results_is_rejected" {
  command = plan

  variables {
    sync_max_results = 2.5
  }

  expect_failures = [var.sync_max_results]
}

run "time_zone_offset_is_rejected" {
  command = plan

  variables {
    time_zone = "-07:00"
  }

  expect_failures = [var.time_zone]
}

# ---------- other ----------

run "empty_required_group_is_rejected" {
  command = plan

  variables {
    required_group = " "
  }

  expect_failures = [var.required_group]
}

run "invalid_log_retention_is_rejected" {
  command = plan

  variables {
    log_retention_days = 10
  }

  expect_failures = [var.log_retention_days]
}

# ---------- dynamo_pitr_days ----------

run "too_many_pitr_days_is_rejected" {
  command = plan

  variables {
    dynamo_pitr_days = 36
  }

  expect_failures = [var.dynamo_pitr_days]
}

run "fractional_pitr_days_is_rejected" {
  command = plan

  variables {
    dynamo_pitr_days = 7.5
  }

  expect_failures = [var.dynamo_pitr_days]
}
