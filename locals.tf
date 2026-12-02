locals {
  # Resources
  title_name = replace(title(var.name), "-", "")

  # Api gateway
  ## Route keys the admin API answers, under the caller's route prefix.
  api_route_keys = var.api_gateway == null ? {} : {
    get_sermon   = "GET ${var.api_gateway.route_prefix}/sermons/{videoId}"
    list_sermons = "GET ${var.api_gateway.route_prefix}/sermons"
    patch_sermon = "PATCH ${var.api_gateway.route_prefix}/sermons/{videoId}"
    start_sync   = "POST ${var.api_gateway.route_prefix}/sermons/sync"
  }

  # Tags
  common_tags = merge(
    {
      "terraform:module:repository" = "https://github.com/cottonwood-faith-lutheran/terraform-was-cottonwood-faith-lutheran-youtube-sermon-management"
      "terraform:module"            = "cottonwood-faith-lutheran-youtube-sermon-management"
    },
    var.tags
  )
}
