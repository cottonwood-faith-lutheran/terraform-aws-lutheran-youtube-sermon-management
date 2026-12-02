<!-- BEGIN_TF_DOCS -->
# Basic example

A sermons table and YouTube sync, with the admin API attached to an HTTP API that uses a
Cognito JWT authorizer, under `/api` (`GET /api/sermons`, ...). In practice the API and
authorizer live in another module.

```bash
terraform init
terraform apply -var-file=example.tfvars
```

## Requirements

| Name | Version |
| ---- | ------- |
| <a name="requirement_terraform"></a> [terraform](#requirement\_terraform) | >= 1.16 |
| <a name="requirement_aws"></a> [aws](#requirement\_aws) | >= 6.72 |

## Providers

| Name | Version |
| ---- | ------- |
| <a name="provider_aws"></a> [aws](#provider\_aws) | >= 6.72 |

## Modules

| Name | Source | Version |
| ---- | ------ | ------- |
| <a name="module_sermons"></a> [sermons](#module\_sermons) | ../.. | n/a |

## Resources

| Name | Type |
| ---- | ---- |
| [aws_apigatewayv2_api.admin](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_api) | resource |
| [aws_apigatewayv2_authorizer.cognito](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_authorizer) | resource |
| [aws_apigatewayv2_stage.default](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/apigatewayv2_stage) | resource |

## Inputs

| Name | Description | Type | Default | Required |
| ---- | ----------- | ---- | ------- | :------: |
| <a name="input_cognito_user_pool_client_id"></a> [cognito\_user\_pool\_client\_id](#input\_cognito\_user\_pool\_client\_id) | App client ID of the admin site's Cognito user pool. | `string` | n/a | yes |
| <a name="input_cognito_user_pool_endpoint"></a> [cognito\_user\_pool\_endpoint](#input\_cognito\_user\_pool\_endpoint) | Issuer URL of the Cognito user pool, e.g. https://cognito-idp.us-east-2.amazonaws.com/us-east-2_XXXXXXXXX. | `string` | n/a | yes |
| <a name="input_youtube_api_key"></a> [youtube\_api\_key](#input\_youtube\_api\_key) | YouTube Data API v3 key (e.g. from a GitHub secret). | `string` | n/a | yes |

## Outputs

| Name | Description |
| ---- | ----------- |
| <a name="output_admin_api_endpoint"></a> [admin\_api\_endpoint](#output\_admin\_api\_endpoint) | Base URL of the admin API. |
| <a name="output_route_keys"></a> [route\_keys](#output\_route\_keys) | Routes the module added. |
| <a name="output_table_name"></a> [table\_name](#output\_table\_name) | DynamoDB videos table. |
<!-- END_TF_DOCS -->