import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { createApiHandler, parseGroups } from "../src/api.ts";
import type { Sermon } from "../src/lib/sermon.ts";
import { FakeStore } from "./fakes.ts";

// Keep test output clean.
console.info = () => {};
console.error = () => {};

const A = "aaaaaaaaaaa";
const B = "bbbbbbbbbbb";
const C = "ccccccccccc";

interface EventOptions {
  body?: unknown;
  query?: Record<string, string>;
  groups?: unknown;
  rawBody?: string;
  base64?: boolean;
}

function makeEvent(method: string, path: string, options: EventOptions = {}): APIGatewayProxyEventV2 {
  const claims: Record<string, unknown> = { sub: "user-1", email: "pastor@example.com" };
  if (options.groups !== undefined) claims["cognito:groups"] = options.groups;
  let body = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  if (body !== undefined && options.base64) body = Buffer.from(body).toString("base64");
  return {
    rawPath: path,
    queryStringParameters: options.query,
    body,
    isBase64Encoded: options.base64 ?? false,
    requestContext: { http: { method, path }, authorizer: { jwt: { claims, scopes: [] } } },
  } as unknown as APIGatewayProxyEventV2;
}

function setup(options: { requiredGroup?: string } = {}) {
  const records: Sermon[] = [
    { videoId: A, publish: true, recorded_date: "2026-11-16", youtube_upload_date: "2026-11-17" },
    { videoId: B, publish: false, youtube_upload_date: "2026-11-30" },
    { videoId: C, publish: true, recorded_date: "2026-11-23", preacher: "Pastor Smith" },
  ];
  const store = new FakeStore(records);
  const syncEvents: unknown[] = [];
  const handler = createApiHandler({
    store,
    startSync: async (event) => {
      syncEvents.push(event);
    },
    requiredGroup: options.requiredGroup,
  });
  const call = async (method: string, path: string, eventOptions?: EventOptions) => {
    const result = await handler(makeEvent(method, path, eventOptions));
    return { status: result.statusCode, body: JSON.parse(result.body ?? "null") };
  };
  return { store, call, syncEvents };
}

describe("GET /sermons", () => {
  it("lists records newest first by recorded date, falling back to upload date", async () => {
    const { call } = setup();
    const { status, body } = await call("GET", "/admin/sermons");
    assert.equal(status, 200);
    assert.equal(body.count, 3);
    assert.deepEqual(
      body.sermons.map((s: Sermon) => s.videoId),
      [B, C, A],
    );
  });

  it("falls back to the upload date when recorded_date is blank", async () => {
    const { store, call } = setup();
    store.items.get(B)!.recorded_date = "";
    const ids = (await call("GET", "/admin/sermons")).body.sermons.map((s: Sermon) => s.videoId);
    assert.deepEqual(ids, [B, C, A]);
  });

  it("filters by publish", async () => {
    const { call } = setup();
    const ids = async (publish: string) =>
      (await call("GET", "/admin/sermons", { query: { publish } })).body.sermons.map((s: Sermon) => s.videoId);
    assert.deepEqual(await ids("true"), [C, A]);
    assert.deepEqual(await ids("false"), [B]);
    assert.equal((await call("GET", "/admin/sermons", { query: { publish: "yes" } })).status, 400);
  });

  it("works under any prefix, stage, or trailing slash", async () => {
    const { call } = setup();
    assert.equal((await call("GET", "/sermons")).status, 200);
    assert.equal((await call("GET", "/prod/api/admin/sermons/")).status, 200);
  });
});

describe("GET /sermons/{videoId}", () => {
  it("returns the record", async () => {
    const { call } = setup();
    const { status, body } = await call("GET", `/admin/sermons/${C}`);
    assert.equal(status, 200);
    assert.deepEqual(body, { videoId: C, publish: true, recorded_date: "2026-11-23", preacher: "Pastor Smith" });
  });

  it("returns 404 for an unknown video and 400 for a malformed ID", async () => {
    const { call } = setup();
    assert.equal((await call("GET", "/admin/sermons/zzzzzzzzzzz")).status, 404);
    assert.equal((await call("GET", "/admin/sermons/short")).status, 400);
    assert.equal((await call("GET", "/admin/sermons/%E0%A4%A")).status, 400);
  });
});

describe("PATCH /sermons/{videoId}", () => {
  it("fills in fields and publishes", async () => {
    const { store, call } = setup();
    const { status, body } = await call("PATCH", `/admin/sermons/${B}`, {
      body: { recorded_date: "2026-11-30", title: "First Sunday of Advent", publish: true },
    });
    assert.equal(status, 200);
    assert.deepEqual(body, {
      videoId: B,
      publish: true,
      youtube_upload_date: "2026-11-30",
      recorded_date: "2026-11-30",
      title: "First Sunday of Advent",
    });
    assert.deepEqual(store.items.get(B), body);
  });

  it("changes type and returns it", async () => {
    const { call } = setup();
    const { status, body } = await call("PATCH", `/admin/sermons/${C}`, { body: { type: "special message" } });
    assert.equal(status, 200);
    assert.equal(body.type, "special message");
    assert.equal((await call("GET", `/admin/sermons/${C}`)).body.type, "special message");
    const list = (await call("GET", "/admin/sermons")).body.sermons;
    assert.equal(list.find((s: Sermon) => s.videoId === C).type, "special message");
  });

  it("clears a field set to null", async () => {
    const { store, call } = setup();
    assert.equal((await call("PATCH", `/admin/sermons/${C}`, { body: { preacher: null } })).status, 200);
    assert.equal(store.items.get(C)!.preacher, "");
  });

  it("accepts a base64-encoded body", async () => {
    const { call } = setup();
    assert.equal((await call("PATCH", `/admin/sermons/${A}`, { body: { publish: false }, base64: true })).status, 200);
  });

  it("returns 400 for invalid input and 404 for an unknown video", async () => {
    const { call } = setup();
    assert.equal((await call("PATCH", `/admin/sermons/${A}`, { rawBody: "{not json" })).status, 400);
    assert.equal((await call("PATCH", `/admin/sermons/${A}`)).status, 400);
    assert.equal((await call("PATCH", `/admin/sermons/${A}`, { body: { publish: "yes" } })).status, 400);
    assert.equal((await call("PATCH", `/admin/sermons/${A}`, { body: { videoId: B } })).status, 400);
    assert.equal((await call("PATCH", "/admin/sermons/zzzzzzzzzzz", { body: { publish: true } })).status, 404);
  });
});

describe("POST /sermons/sync", () => {
  it("starts a sync with the default count", async () => {
    const { call, syncEvents } = setup();
    const { status, body } = await call("POST", "/admin/sermons/sync");
    assert.equal(status, 202);
    assert.deepEqual(body, { status: "started" });
    assert.deepEqual(syncEvents, [{}]);
  });

  it("passes max_results through", async () => {
    const { call, syncEvents } = setup();
    assert.equal((await call("POST", "/admin/sermons/sync", { body: { max_results: 100 } })).status, 202);
    assert.deepEqual(syncEvents, [{ max_results: 100 }]);
  });

  it("rejects a bad max_results without starting a sync", async () => {
    const { call, syncEvents } = setup();
    assert.equal((await call("POST", "/admin/sermons/sync", { body: { max_results: 0 } })).status, 400);
    assert.equal((await call("POST", "/admin/sermons/sync", { body: { max_results: "5" } })).status, 400);
    assert.equal((await call("POST", "/admin/sermons/sync", { body: [] })).status, 400);
    assert.deepEqual(syncEvents, []);
  });
});

describe("routing", () => {
  it("returns 405 for the wrong method and 404 for unknown paths", async () => {
    const { call } = setup();
    assert.equal((await call("DELETE", "/admin/sermons")).status, 405);
    assert.equal((await call("DELETE", `/admin/sermons/${A}`)).status, 405);
    assert.equal((await call("GET", "/admin/sermons/sync")).status, 405);
    assert.equal((await call("PATCH", "/admin/sermons/sync", { body: { publish: true } })).status, 405);
    assert.equal((await call("GET", "/admin/other")).status, 404);
  });

  it("returns 500 without details when the store fails", async () => {
    const { store, call } = setup();
    store.listAll = async () => {
      throw new Error("dynamo exploded");
    };
    const { status, body } = await call("GET", "/admin/sermons");
    assert.equal(status, 500);
    assert.deepEqual(body, { error: "Internal server error" });
  });
});

describe("required group", () => {
  it("allows members of the group, as a JWT authorizer formats it", async () => {
    const { call } = setup({ requiredGroup: "admin" });
    assert.equal((await call("GET", "/admin/sermons", { groups: "[admin members]" })).status, 200);
  });

  it("rejects callers without the group", async () => {
    const { call } = setup({ requiredGroup: "admin" });
    assert.equal((await call("GET", "/admin/sermons", { groups: "[members]" })).status, 403);
    assert.equal((await call("GET", "/admin/sermons")).status, 403);
    assert.equal((await call("GET", "/admin/sermons", { groups: "[administrators]" })).status, 403);
  });
});

describe("parseGroups", () => {
  it("parses the formats authorizers use", () => {
    assert.deepEqual(parseGroups("[admin members]"), ["admin", "members"]);
    assert.deepEqual(parseGroups("[admin]"), ["admin"]);
    assert.deepEqual(parseGroups("admin,members"), ["admin", "members"]);
    assert.deepEqual(parseGroups(["admin"]), ["admin"]);
    assert.deepEqual(parseGroups("[]"), []);
    assert.deepEqual(parseGroups(undefined), []);
  });
});
