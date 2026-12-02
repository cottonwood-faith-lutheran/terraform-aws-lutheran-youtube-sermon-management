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
