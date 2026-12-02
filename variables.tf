# REQUIRED PARAMETERS
# These parameters must be supplied when consuming this module.
variable "name" {
  description = "Name prefix for every resource the module creates, e.g. \"faith-lutheran-sermons\"."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,38}[a-z0-9]$", var.name))
    error_message = "name must be 3-40 characters of lowercase letters, digits and hyphens, starting with a letter and not ending with a hyphen."
  }
}

variable "primary_region" {
  description = "AWS region to create the module's resources in."
  type        = string

  validation {
    condition     = can(regex("^[a-z]{2}-[a-z]+-[0-9]$", var.primary_region))
    error_message = "primary_region must be a valid AWS region name, e.g. us-east-1."
  }
}

variable "youtube_api_key" {
  description = "YouTube Data API v3 key used by the sync. Stored as an SSM SecureString through a write-only argument, so it never lands in Terraform state."
  ephemeral   = true
  sensitive   = true
  type        = string

  validation {
    condition     = length(trimspace(var.youtube_api_key)) > 0
    error_message = "youtube_api_key must not be empty."
  }
}

variable "youtube_channel_handle" {
  description = "Handle of the YouTube channel to sync, including the @, e.g. \"@faithlutherancottonwoodaz7277\"."
  type        = string

  validation {
    condition     = can(regex("^@[A-Za-z0-9._-]{3,30}$", var.youtube_channel_handle))
    error_message = "youtube_channel_handle must start with @ followed by 3-30 letters, digits, periods, underscores or hyphens."
  }
}

# OPTIONAL PARAMETERS
# These parameters have reasonable defaults.
variable "api_gateway" {
  default     = null
  description = <<-EOT
    Existing API Gateway HTTP API to attach the admin routes to. Leave null to attach the api_lambda_* outputs yourself.
      api_id               - ID of the HTTP API.
      execution_arn        - Execution ARN of the HTTP API (for the Lambda invoke permission).
      authorization_type   - JWT, CUSTOM (Lambda authorizer), AWS_IAM or NONE. NONE leaves the routes open to anyone.
      authorizer_id        - Authorizer for JWT or CUSTOM.
      authorization_scopes - OAuth scopes a JWT must carry for these routes.
      route_prefix         - Path prefix for the routes, e.g. "/admin" gives GET /admin/sermons. Empty (the default) gives GET /sermons.
  EOT
  type = object({
    api_id               = string
    authorization_scopes = optional(list(string))
    authorization_type   = optional(string, "JWT")
    authorizer_id        = optional(string)
    execution_arn        = string
    route_prefix         = optional(string, "")
  })

  validation {
    condition     = var.api_gateway == null ? true : contains(["JWT", "CUSTOM", "AWS_IAM", "NONE"], var.api_gateway.authorization_type)
    error_message = "api_gateway.authorization_type must be one of JWT, CUSTOM, AWS_IAM or NONE."
  }

  validation {
    condition     = var.api_gateway == null ? true : !contains(["JWT", "CUSTOM"], var.api_gateway.authorization_type) || var.api_gateway.authorizer_id != null
    error_message = "api_gateway.authorizer_id is required when authorization_type is JWT or CUSTOM."
  }

  validation {
    condition     = var.api_gateway == null ? true : can(regex("^(/[A-Za-z0-9._-]+)*$", var.api_gateway.route_prefix))
    error_message = "api_gateway.route_prefix must be empty or start with / and contain only path segments of letters, digits, periods, underscores and hyphens, with no trailing slash."
  }
}

variable "dynamo_pitr_days" {
  default     = 0
  description = "Number of days to retain point-in-time recovery (PITR) backups of the sermons table. 0 disables PITR."
  type        = number

  validation {
    condition     = floor(var.dynamo_pitr_days) == var.dynamo_pitr_days && var.dynamo_pitr_days >= 0 && var.dynamo_pitr_days <= 35
    error_message = "dynamo_pitr_days must be a whole number from 0 to 35."
  }
}

variable "lambda_application_log_level" {
  default     = "INFO"
  description = "Application log level for the Lambdas."
  type        = string

  validation {
    condition     = contains(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"], var.lambda_application_log_level)
    error_message = "The lambda_application_log_level value must be one of TRACE, DEBUG, INFO, WARN, ERROR, or FATAL."
  }
}

variable "lambda_system_log_level" {
  default     = "INFO"
  description = "System log level for the Lambdas."
  type        = string

  validation {
    condition     = contains(["DEBUG", "INFO", "WARN"], var.lambda_system_log_level)
    error_message = "The lambda_system_log_level value must be one of DEBUG, INFO, or WARN."
  }
}

variable "log_retention_days" {
  default     = 30
  description = "How long to keep the Lambdas' CloudWatch logs."
  type        = number

  validation {
    condition     = contains([0, 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731], var.log_retention_days)
    error_message = "The log_retention_days value must be one of 0, 1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, or 731. If you select 0, the events in the log group are always retained and never expire."
  }
}

variable "permissions_boundary_arn" {
  default     = null
  description = "ARN of an IAM permissions boundary policy to attach to the Lambda roles, if your account requires one."
  type        = string
}

variable "required_group" {
  default     = null
  description = "Cognito group (from the JWT cognito:groups claim) the admin API requires, e.g. \"admin\". Checked by the Lambda in addition to the API Gateway authorizer. Leave null to rely on the authorizer alone."
  type        = string

  validation {
    condition     = var.required_group == null ? true : length(trimspace(var.required_group)) > 0
    error_message = "required_group must not be empty; use null to disable the check."
  }
}

variable "sync_max_results" {
  default     = 25
  description = "How many of the channel's latest uploads each scheduled sync checks for new videos. Sent to the sync Lambda as {\"max_results\": N}."
  type        = number

  validation {
    condition     = floor(var.sync_max_results) == var.sync_max_results && var.sync_max_results >= 1 && var.sync_max_results <= 500
    error_message = "sync_max_results must be a whole number from 1 to 500."
  }
}

variable "sync_schedule_expression" {
  default     = "cron(0 12 * * ? *)"
  description = "EventBridge schedule for the YouTube sync (UTC). The default runs daily at 12:00 UTC (5:00 AM in Arizona). Null disables the schedule; POST /sermons/sync still works."
  type        = string
}

variable "table_deletion_protection" {
  default     = true
  description = "Protect the sermons table from being deleted (including by terraform destroy)."
  type        = bool
}

variable "tags" {
  default     = {}
  description = "Additional tags to merge into module tags."
  type        = map(string)
}

variable "time_zone" {
  default     = "UTC"
  description = "IANA time zone used to turn YouTube's upload time into the youtube_upload_date of new records, e.g. \"America/Phoenix\"."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$", var.time_zone))
    error_message = "time_zone must be an IANA time zone name such as UTC or America/Phoenix."
  }
}

variable "youtube_api_key_version" {
  default     = 1
  description = "Increase this to write a new youtube_api_key to SSM. Terraform only stores the key when this changes."
  type        = number
}
