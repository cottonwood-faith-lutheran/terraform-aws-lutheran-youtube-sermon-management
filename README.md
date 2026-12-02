<!-- BEGIN_TF_DOCS -->
# Lutheran YouTube sermon management

A Terraform module that keeps a church's sermon videos in DynamoDB, where staff
add the service details and choose what the website publishes.

- An **EventBridge schedule** (daily by default) runs a **sync Lambda**. It reads the
  channel's latest uploads from the YouTube Data API v3, using an API key, and adds
  any video not yet in the table as a new record with `publish = false`.
  Existing records are never changed.
- Staff fill in the rest of each record and set `publish = true`, either directly in
  DynamoDB or through the **admin API Lambda**, which can be attached to an existing
  API Gateway HTTP API.

The compiled Lambdas are committed at `lambda/dist/*.mjs`, so using the module
needs only Terraform: no Node.js or build step.

## Usage

```hcl
module "sermons" {
  source  = "cottonwood-faith-lutheran/lutheran-youtube-sermon-management/aws"
  version = "~> 1.0"

  name                   = "faith-lutheran-sermons"
  primary_region         = "us-east-2"
  time_zone              = "America/Phoenix"
  youtube_api_key        = var.youtube_api_key
  youtube_channel_handle = "@faithlutherancottonwoodaz7277"

  # Optional: attach the routes to an existing HTTP API that already has a Cognito JWT authorizer.
  api_gateway = {
    api_id        = aws_apigatewayv2_api.admin.id
    authorizer_id = aws_apigatewayv2_authorizer.cognito.id
    execution_arn = aws_apigatewayv2_api.admin.execution_arn
  }
  required_group = "admin"

  tags = var.tags
}
```

Authentication, CORS, stages and custom domains belong to the API Gateway you pass in.
With `api_gateway` left null, nothing is attached: point your own integration at the
`api_lambda_invoke_arn` output (Lambda proxy, payload format 2.0) and grant
`apigateway.amazonaws.com` permission to invoke `api_lambda_function_name`.

## Passing the API key from a GitHub secret

Store the key as a GitHub Actions secret, e.g. `YOUTUBE_API_KEY`, and hand it to Terraform through
the environment:

```yaml
env:
  TF_VAR_youtube_api_key: ${{ secrets.YOUTUBE_API_KEY }}
```

Declare the variable in the root module, and in any module in between, as `ephemeral` and `sensitive`:

```hcl
variable "youtube_api_key" {
  description = "YouTube Data API v3 key, from a GitHub secret."
  ephemeral   = true
  sensitive   = true
  type        = string
}
```

`ephemeral` keeps the key out of saved plan files and state; `sensitive` alone does not. Because the
plan doesn't hold the key, set `TF_VAR_youtube_api_key` for both `terraform plan` and
`terraform apply <planfile>`.

## Sermon records

The table is keyed on `videoId`, the YouTube video ID. Staff can edit every field except `videoId` and `channel`:

| Field | Type | Notes |
|---|---|---|
| `videoId` | string | Partition key. Set by the sync. |
| `channel` | string | YouTube handle the video came from. Set by the sync; read-only in the API. |
| `publish` | boolean | Whether the website shows the video. New records start as `false`. |
| `recorded_date` | string | |
| `lectionary_year` | string | |
| `psalm` | string | |
| `old_testament_reading` | string | |
| `epistle_reading` | string | |
| `new_testament_reading` | string | |
| `title` | string | For a sermon, the liturgical day. |
| `preacher` | string | |
| `type` | string | Any text, e.g. `sermon`. The sync sets new records to `sermon`. |
| `youtube_upload_date` | string | Prefilled by the sync as `YYYY-MM-DD` in `time_zone`. |

A new record looks like this until staff fill it in:

```json
{
  "videoId": "dQw4w9WgXcQ",
  "channel": "@faithlutherancottonwoodaz7277",
  "publish": false,
  "type": "sermon",
  "youtube_upload_date": "2026-11-30",
  "recorded_date": "",
  "lectionary_year": "",
  "psalm": "",
  "old_testament_reading": "",
  "epistle_reading": "",
  "new_testament_reading": "",
  "title": "",
  "preacher": ""
}
```

DynamoDB has no column schema, so the sync writes every field, blank where unknown, to make them
all visible when you edit items in the DynamoDB console. Clearing a field leaves it blank.

## The sync

The schedule sends `{"max_results": <sync_max_results>}` to the sync Lambda, which checks that
many of the channel's newest public uploads (default 25, up to 500). Invoke the Lambda yourself
with a larger `max_results` to backfill older videos. Each run costs about 1 unit per 50 uploads
checked, plus 1, of YouTube's 10,000 free units per day.

Only public uploads are visible to an API key. A scheduled livestream that hasn't started yet is
added with a blank `youtube_upload_date`.

## The admin API

| Route | What it does |
|---|---|
| `GET {prefix}/sermons` | All records, newest first by `recorded_date`, then `youtube_upload_date`. Query: `publish=true` or `publish=false`. |
| `GET {prefix}/sermons/{videoId}` | One record. |
| `PATCH {prefix}/sermons/{videoId}` | Edit fields. |
| `POST {prefix}/sermons/sync` | Check YouTube for new videos now. Optional body `{"max_results": 100}`. Returns `202` right away. |

`{prefix}` is `api_gateway.route_prefix` (empty by default).

A PATCH body holds only the fields to change. `null` or `""` clears a text field, and `publish`
must be `true` or `false`. Unknown fields, and the read-only `videoId` and `channel`, are rejected:

```json
{ "recorded_date": "2026-11-30", "title": "First Sunday of Advent", "preacher": "Pastor Smith", "publish": true }
```

`required_group` makes the Lambda also require that group in the JWT `cognito:groups` claim,
on top of the API Gateway authorizer.

## Things to know

- **API key.** `youtube_api_key` is written to an SSM SecureString through a write-only
  argument, so it never lands in Terraform state. Terraform only writes it when
  `youtube_api_key_version` changes: bump that number to roll out a new key.
  Updating the GitHub secret alone does nothing.
- **Deleted videos.** The sync only adds records. If a video is deleted from YouTube, its
  record stays until someone deletes it or sets `publish` to `false`.
- **Website build.** Grant the build `dynamodb:Scan` on `table_arn` and use the records
  with `publish = true`.

## Development

Install the tooling once (commitlint, semantic-release) and the git hooks:

```bash
pnpm install && lefthook install
```

The Lambdas are TypeScript in `lambda/src`, bundled with esbuild into `lambda/dist`:

```bash
cd lambda && pnpm install && pnpm run typecheck && pnpm run build && pnpm test
```

```bash
terraform init -backend=false && terraform test
```

The bundles in `lambda/dist/*.mjs` are what Terraform deploys, so they are committed:

- The lefthook pre-commit hook rebuilds and stages them whenever `lambda/src` changes.
- CI on each branch typechecks, builds and tests them, and notes if the committed bundles are stale.
- The release workflow rebuilds them from source and commits them with each release, so every
  tag the Terraform Registry serves carries bundles built from its own source.

`scripts/fetch-sermons.mjs` checks an API key against a channel and writes the uploads to
`output/` as JSON and CSV: copy `.env.example` to `.env`, add the key, and run `pnpm run fetch`.

## Requirements

| Name | Version |
| ---- | ------- |
| <a name="requirement_terraform"></a> [terraform](#requirement\_terraform) | >= 1.16 |
| <a name="requirement_archive"></a> [archive](#requirement\_archive) | >= 2.8 |
| <a name="requirement_aws"></a> [aws](#requirement\_aws) | >= 6.72 |

## Providers

| Name | Version |
| ---- | ------- |
| <a name="provider_archive"></a> [archive](#provider\_archive) | >= 2.8 |
| <a name="provider_aws"></a> [aws](#provider\_aws) | >= 6.72 |

## Resources

| Name | Type |
| ---- | ---- |
| [aws_apigatewayv2_integration.api](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_integration) | resource |
| [aws_apigatewayv2_route.api](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_route) | resource |
| [aws_cloudwatch_event_rule.sync_schedule](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_event_rule) | resource |
| [aws_cloudwatch_event_target.sync_schedule](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_event_target) | resource |
| [aws_cloudwatch_log_group.api_lambda_log_group](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_cloudwatch_log_group.sync_lambda_log_group](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_dynamodb_table.youtube_sermons](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/dynamodb_table) | resource |
| [aws_iam_role.api_lambda_role](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.sync_lambda_role](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role_policy.api_lambda_role_policy](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.sync_lambda_role_policy](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_lambda_function.api_lambda](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_lambda_function.sync_lambda](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_lambda_function_event_invoke_config.sync_lambda](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function_event_invoke_config) | resource |
| [aws_lambda_permission.api_gateway_lambda_permission](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_permission) | resource |
| [aws_lambda_permission.sync_schedule_lambda_permission](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_permission) | resource |
| [aws_ssm_parameter.youtube_api_key](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/ssm_parameter) | resource |

## Inputs

| Name | Description | Type | Default | Required |
| ---- | ----------- | ---- | ------- | :------: |
| <a name="input_name"></a> [name](#input\_name) | Name prefix for every resource the module creates, e.g. "faith-lutheran-sermons". | `string` | n/a | yes |
| <a name="input_primary_region"></a> [primary\_region](#input\_primary\_region) | AWS region to create the module's resources in. | `string` | n/a | yes |
| <a name="input_youtube_api_key"></a> [youtube\_api\_key](#input\_youtube\_api\_key) | YouTube Data API v3 key used by the sync. Stored as an SSM SecureString through a write-only argument, so it never lands in Terraform state. | `string` | n/a | yes |
| <a name="input_youtube_channel_handle"></a> [youtube\_channel\_handle](#input\_youtube\_channel\_handle) | Handle of the YouTube channel to sync, including the @, e.g. "@faithlutherancottonwoodaz7277". | `string` | n/a | yes |
| <a name="input_api_gateway"></a> [api\_gateway](#input\_api\_gateway) | Existing API Gateway HTTP API to attach the admin routes to. Leave null to attach the api\_lambda\_* outputs yourself.<br/>  api\_id               - ID of the HTTP API.<br/>  execution\_arn        - Execution ARN of the HTTP API (for the Lambda invoke permission).<br/>  authorization\_type   - JWT, CUSTOM (Lambda authorizer), AWS\_IAM or NONE. NONE leaves the routes open to anyone.<br/>  authorizer\_id        - Authorizer for JWT or CUSTOM.<br/>  authorization\_scopes - OAuth scopes a JWT must carry for these routes.<br/>  route\_prefix         - Path prefix for the routes, e.g. "/admin" gives GET /admin/sermons. Empty (the default) gives GET /sermons. | <pre>object({<br/>    api_id               = string<br/>    authorization_scopes = optional(list(string))<br/>    authorization_type   = optional(string, "JWT")<br/>    authorizer_id        = optional(string)<br/>    execution_arn        = string<br/>    route_prefix         = optional(string, "")<br/>  })</pre> | `null` | no |
| <a name="input_dynamo_pitr_days"></a> [dynamo\_pitr\_days](#input\_dynamo\_pitr\_days) | Number of days to retain point-in-time recovery (PITR) backups of the sermons table. 0 disables PITR. | `number` | `0` | no |
| <a name="input_lambda_application_log_level"></a> [lambda\_application\_log\_level](#input\_lambda\_application\_log\_level) | Application log level for the Lambdas. | `string` | `"INFO"` | no |
| <a name="input_lambda_system_log_level"></a> [lambda\_system\_log\_level](#input\_lambda\_system\_log\_level) | System log level for the Lambdas. | `string` | `"INFO"` | no |
| <a name="input_log_retention_days"></a> [log\_retention\_days](#input\_log\_retention\_days) | How long to keep the Lambdas' CloudWatch logs. | `number` | `30` | no |
| <a name="input_permissions_boundary_arn"></a> [permissions\_boundary\_arn](#input\_permissions\_boundary\_arn) | ARN of an IAM permissions boundary policy to attach to the Lambda roles, if your account requires one. | `string` | `null` | no |
| <a name="input_required_group"></a> [required\_group](#input\_required\_group) | Cognito group (from the JWT cognito:groups claim) the admin API requires, e.g. "admin". Checked by the Lambda in addition to the API Gateway authorizer. Leave null to rely on the authorizer alone. | `string` | `null` | no |
| <a name="input_sync_max_results"></a> [sync\_max\_results](#input\_sync\_max\_results) | How many of the channel's latest uploads each scheduled sync checks for new videos. Sent to the sync Lambda as {"max\_results": N}. | `number` | `25` | no |
| <a name="input_sync_schedule_expression"></a> [sync\_schedule\_expression](#input\_sync\_schedule\_expression) | EventBridge schedule for the YouTube sync (UTC). The default runs daily at 12:00 UTC (5:00 AM in Arizona). Null disables the schedule; POST /sermons/sync still works. | `string` | `"cron(0 12 * * ? *)"` | no |
| <a name="input_table_deletion_protection"></a> [table\_deletion\_protection](#input\_table\_deletion\_protection) | Protect the sermons table from being deleted (including by terraform destroy). | `bool` | `true` | no |
| <a name="input_tags"></a> [tags](#input\_tags) | Additional tags to merge into module tags. | `map(string)` | `{}` | no |
| <a name="input_time_zone"></a> [time\_zone](#input\_time\_zone) | IANA time zone used to turn YouTube's upload time into the youtube\_upload\_date of new records, e.g. "America/Phoenix". | `string` | `"UTC"` | no |
| <a name="input_youtube_api_key_version"></a> [youtube\_api\_key\_version](#input\_youtube\_api\_key\_version) | Increase this to write a new youtube\_api\_key to SSM. Terraform only stores the key when this changes. | `number` | `1` | no |

## Outputs

| Name | Description |
| ---- | ----------- |
| <a name="output_api_lambda_function_arn"></a> [api\_lambda\_function\_arn](#output\_api\_lambda\_function\_arn) | ARN of the admin API Lambda. |
| <a name="output_api_lambda_function_name"></a> [api\_lambda\_function\_name](#output\_api\_lambda\_function\_name) | Name of the admin API Lambda. Grant API Gateway lambda:InvokeFunction on it if you attach it yourself. |
| <a name="output_api_lambda_invoke_arn"></a> [api\_lambda\_invoke\_arn](#output\_api\_lambda\_invoke\_arn) | Invoke ARN of the admin API Lambda, for an API Gateway integration\_uri (use payload format 2.0). |
| <a name="output_api_route_keys"></a> [api\_route\_keys](#output\_api\_route\_keys) | Map of the API Gateway route keys created on var.api\_gateway; empty when it is null. |
| <a name="output_sync_lambda_function_arn"></a> [sync\_lambda\_function\_arn](#output\_sync\_lambda\_function\_arn) | ARN of the YouTube sync Lambda. |
| <a name="output_sync_lambda_function_name"></a> [sync\_lambda\_function\_name](#output\_sync\_lambda\_function\_name) | Name of the YouTube sync Lambda. Invoke it to sync immediately. |
| <a name="output_table_arn"></a> [table\_arn](#output\_table\_arn) | ARN of the DynamoDB sermons table. Grant the website build dynamodb:Scan on it to read the records. |
| <a name="output_table_name"></a> [table\_name](#output\_table\_name) | Name of the DynamoDB sermons table. |
| <a name="output_youtube_api_key_parameter_name"></a> [youtube\_api\_key\_parameter\_name](#output\_youtube\_api\_key\_parameter\_name) | Name of the SSM SecureString parameter holding the YouTube API key. |

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/), which commitlint enforces through lefthook. Releases and the changelog are generated by semantic-release when changes merge to `main`.

The documentation tables above are generated by [terraform-docs](https://terraform-docs.io/) on pre-commit. To change the surrounding text, edit `docs/header.md` or `docs/footer.md` (or `modules/<name>/docs/header.md` for a submodule), not this README.

## License

MIT licensed. See [LICENSE](https://github.com/cottonwood-faith-lutheran/terraform-aws-lutheran-youtube-sermon-management/blob/main/LICENSE).
<!-- END_TF_DOCS -->
