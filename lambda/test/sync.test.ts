import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GetParameterCommand } from "@aws-sdk/client-ssm";
import { cachedParameter, createSyncHandler } from "../src/sync.ts";
import { FakeStore, fakeYoutube, vid, type FakeUpload } from "./fakes.ts";

// Keep test output clean.
console.info = () => {};

function syncWith(store: FakeStore, uploads: FakeUpload[], timeZone = "America/Phoenix") {
  const youtube = fakeYoutube(uploads);
  const handler = createSyncHandler({
    store,
    getApiKey: async () => "key",
    channelHandle: "@church",
    defaultMaxResults: 25,
    timeZone,
    fetchFn: youtube.fetchFn,
  });
  return { handler, urls: youtube.urls };
}

describe("sync handler", () => {
  it("adds new videos unpublished, with every attribute, the channel and the local upload date", async () => {
    const store = new FakeStore();
    const { handler } = syncWith(store, [
      { videoId: vid(1), publishedAt: "2026-12-01T03:30:00Z" },
      { videoId: vid(2), publishedAt: "2026-11-23T17:00:00Z" },
    ]);
    const summary = await handler({ max_results: 10 });

    assert.deepEqual(summary, { checked: 2, inserted: 2, insertedVideoIds: [vid(1), vid(2)] });
    assert.deepEqual(store.items.get(vid(1)), {
      videoId: vid(1),
      publish: false,
      channel: "@church",
      recorded_date: "",
      lectionary_year: "",
      psalm: "",
      old_testament_reading: "",
      epistle_reading: "",
      new_testament_reading: "",
      title: "",
      preacher: "",
      type: "sermon",
      youtube_upload_date: "2026-11-30",
    });
  });

  it("never changes a record that already exists", async () => {
    const existing = { videoId: vid(1), publish: true, preacher: "Pastor Smith", youtube_upload_date: "edited by staff" };
    const store = new FakeStore([existing]);
    const { handler } = syncWith(store, [
      { videoId: vid(1), publishedAt: "2026-11-30T17:00:00Z" },
      { videoId: vid(2), publishedAt: "2026-11-23T17:00:00Z" },
    ]);
    const summary = await handler({ max_results: 10 });

    assert.deepEqual(summary, { checked: 2, inserted: 1, insertedVideoIds: [vid(2)] });
    assert.deepEqual(store.items.get(vid(1)), existing);
  });

  it("leaves youtube_upload_date blank for a livestream that hasn't started", async () => {
    const store = new FakeStore();
    const { handler } = syncWith(store, [{ videoId: vid(1) }]);
    await handler({});
    assert.equal(store.items.get(vid(1))!.youtube_upload_date, "");
  });

  it("checks only the latest max_results uploads", async () => {
    const store = new FakeStore();
    const { handler } = syncWith(
      store,
      Array.from({ length: 40 }, (_, i) => ({ videoId: vid(i), publishedAt: "2026-11-01T17:00:00Z" })),
    );
    assert.equal((await handler({ max_results: 5 })).checked, 5);
    assert.deepEqual([...store.items.keys()], [vid(0), vid(1), vid(2), vid(3), vid(4)]);
  });

  it("uses the default count for an event without max_results (e.g. an EventBridge envelope)", async () => {
    const store = new FakeStore();
    const { handler } = syncWith(
      store,
      Array.from({ length: 40 }, (_, i) => ({ videoId: vid(i) })),
    );
    assert.equal((await handler({ "detail-type": "Scheduled Event" } as any)).checked, 25);
    assert.equal((await handler(undefined)).checked, 25);
  });

  it("rejects a bad max_results before calling YouTube", async () => {
    const { handler, urls } = syncWith(new FakeStore(), []);
    await assert.rejects(handler({ max_results: 0 }), /max_results/);
    await assert.rejects(handler({ max_results: "10" }), /max_results/);
    assert.equal(urls.length, 0);
  });

  it("refuses an unknown time zone at startup", () => {
    assert.throws(() => syncWith(new FakeStore(), [], "Not/AZone"), RangeError);
  });
});

describe("cachedParameter", () => {
  it("reads the parameter with decryption once and reuses it", async () => {
    const calls: GetParameterCommand[] = [];
    const ssm = {
      send: async (command: GetParameterCommand) => {
        calls.push(command);
        return { Parameter: { Value: " the-key\n" } };
      },
    };
    const get = cachedParameter(ssm as any, "/x/key");
    assert.equal(await get(), "the-key");
    assert.equal(await get(), "the-key");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].input, { Name: "/x/key", WithDecryption: true });
  });

  it("retries after a failure and rejects an empty value", async () => {
    const answers: unknown[] = [new Error("throttled"), { Parameter: { Value: "" } }, { Parameter: { Value: "k" } }];
    const ssm = {
      send: async () => {
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    };
    const get = cachedParameter(ssm as any, "/x/key");
    await assert.rejects(get(), /throttled/);
    await assert.rejects(get(), /is empty/);
    assert.equal(await get(), "k");
  });
});
