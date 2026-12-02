// Checks the committed bundles (dist/*.mjs) -- the files Terraform actually
// deploys -- load as ES modules and export the handlers Lambda calls.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Read by the bundles when first imported, as on a Lambda cold start.
process.env.SERMONS_TABLE = "test";
process.env.SYNC_FUNCTION_NAME = "test-sync";
process.env.YOUTUBE_CHANNEL_HANDLE = "@test";
process.env.YOUTUBE_API_KEY_PARAMETER = "/test/key";
process.env.REQUIRED_GROUP = "admin";
process.env.TIME_ZONE = "America/Phoenix";
process.env.DEFAULT_MAX_RESULTS = "25";
process.env.AWS_REGION ??= "us-east-1";
console.info = () => {};

type Handler = (event: unknown) => Promise<any>;

for (const name of ["api", "sync"]) {
  const bundleUrl = new URL(`../dist/${name}.mjs`, import.meta.url);

  describe(`committed ${name} bundle`, () => {
    it("is an ES module exporting an async handler", async () => {
      const mod = (await import(bundleUrl.href)) as { handler?: unknown };
      assert.equal(typeof mod.handler, "function");
    });

    it("does not bundle the AWS SDK (the nodejs24.x runtime provides it)", () => {
      const source = readFileSync(bundleUrl, "utf8");
      assert.match(source, /from"@aws-sdk\/client-dynamodb"/);
      assert.ok(source.length < 30_000, `bundle is ${source.length} bytes`);
    });
  });
}

describe("committed api bundle behavior", () => {
  it("enforces REQUIRED_GROUP from the environment (no AWS calls needed)", async () => {
    const { handler } = (await import(new URL("../dist/api.mjs", import.meta.url).href)) as { handler: Handler };
    const result = await handler({
      rawPath: "/admin/sermons",
      requestContext: { http: { method: "GET" }, authorizer: { jwt: { claims: { "cognito:groups": "[members]" } } } },
    });
    assert.equal(result.statusCode, 403);
  });
});
