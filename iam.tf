data "aws_iam_policy_document" "lambda_assume_role_policy_document" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Api lambda
resource "aws_iam_role" "api_lambda_role" {
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume_role_policy_document.json
  description          = "IAM role for the ${var.name} sermon admin API Lambda function."
  name                 = "${local.title_name}ApiLambdaRole"
  permissions_boundary = var.permissions_boundary_arn
  tags = merge(
    {
      "Name" = "${local.title_name}ApiLambdaRole"
    },
    local.common_tags
  )
}

data "aws_iam_policy_document" "api_lambda_role_policy_document" {
  statement {
    actions = [
      "dynamodb:GetItem",
      "dynamodb:Scan",
      "dynamodb:UpdateItem"
    ]
    effect    = "Allow"
    resources = [aws_dynamodb_table.youtube_sermons.arn]
    sid       = "ReadWriteSermons"
  }
  statement {
    actions = [
      "lambda:InvokeFunction"
    ]
    effect    = "Allow"
    resources = [aws_lambda_function.sync_lambda.arn]
    sid       = "StartSync"
  }
  statement {
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents"
    ]
    effect    = "Allow"
    resources = ["${aws_cloudwatch_log_group.api_lambda_log_group.arn}:*"]
    sid       = "WriteLogs"
  }
}

resource "aws_iam_role_policy" "api_lambda_role_policy" {
  name   = "api-lambda-role-policy"
  role   = aws_iam_role.api_lambda_role.id
  policy = data.aws_iam_policy_document.api_lambda_role_policy_document.json
}

# Sync lambda
resource "aws_iam_role" "sync_lambda_role" {
  assume_role_policy   = data.aws_iam_policy_document.lambda_assume_role_policy_document.json
  description          = "IAM role for the ${var.name} YouTube sync Lambda function."
  name                 = "${local.title_name}SyncLambdaRole"
  permissions_boundary = var.permissions_boundary_arn
  tags = merge(
    {
      "Name" = "${local.title_name}SyncLambdaRole"
    },
    local.common_tags
  )
}

data "aws_iam_policy_document" "sync_lambda_role_policy_document" {
  statement {
    actions = [
      "dynamodb:PutItem"
    ]
    effect    = "Allow"
    resources = [aws_dynamodb_table.youtube_sermons.arn]
    sid       = "AddSermons"
  }
  # SecureString with the AWS managed aws/ssm key: its key policy already
  # allows decryption through SSM, so no kms:Decrypt statement is needed.
  statement {
    actions = [
      "ssm:GetParameter"
    ]
    effect    = "Allow"
    resources = [aws_ssm_parameter.youtube_api_key.arn]
    sid       = "ReadYoutubeApiKey"
  }
  statement {
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents"
    ]
    effect    = "Allow"
    resources = ["${aws_cloudwatch_log_group.sync_lambda_log_group.arn}:*"]
    sid       = "WriteLogs"
  }
}

resource "aws_iam_role_policy" "sync_lambda_role_policy" {
  name   = "sync-lambda-role-policy"
  role   = aws_iam_role.sync_lambda_role.id
  policy = data.aws_iam_policy_document.sync_lambda_role_policy_document.json
}
