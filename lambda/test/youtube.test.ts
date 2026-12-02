import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createYoutubeClient, YoutubeApiError } from "../src/lib/youtube.ts";
import { fakeYoutube, vid } from "./fakes.ts";

const uploads = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ videoId: vid(i), publishedAt: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T17:00:00Z` }));

describe("getLatestUploads", () => {
  it("returns the newest uploads with their publish times, in one cheap call", async () => {
    const { fetchFn, urls } = fakeYoutube([{ videoId: vid(1), publishedAt: "2026-11-30T17:00:00Z" }, { videoId: vid(2) }]);
    const result = await createYoutubeClient("secret-key", fetchFn).getLatestUploads("@church", 25);

    assert.deepEqual(result, [
      { videoId: vid(1), publishedAt: "2026-11-30T17:00:00Z" },
      { videoId: vid(2), publishedAt: null },
    ]);
    assert.deepEqual(
      urls.map((u) => u.pathname.split("/").pop()),
      ["channels", "playlistItems"],
    );
    assert.equal(urls[0].searchParams.get("forHandle"), "@church");
    assert.equal(urls[1].searchParams.get("maxResults"), "25");
    assert.ok(urls.every((u) => u.searchParams.get("key") === "secret-key"));
  });

  it("stops at maxResults even when the channel has more", async () => {
    const { fetchFn } = fakeYoutube(uploads(30));
    const result = await createYoutubeClient("k", fetchFn).getLatestUploads("@church", 10);
    assert.deepEqual(
      result.map((u) => u.videoId),
      Array.from({ length: 10 }, (_, i) => vid(i)),
    );
  });

  it("pages past 50 and requests only what is still needed", async () => {
    const { fetchFn, urls } = fakeYoutube(uploads(200));
    const result = await createYoutubeClient("k", fetchFn).getLatestUploads("@church", 120);
    assert.equal(result.length, 120);
    assert.equal(result[119].videoId, vid(119));
    const pageSizes = urls.filter((u) => u.pathname.endsWith("playlistItems")).map((u) => u.searchParams.get("maxResults"));
    assert.deepEqual(pageSizes, ["50", "50", "20"]);
  });

  it("returns everything when the channel has fewer than maxResults", async () => {
    const { fetchFn } = fakeYoutube(uploads(3));
    assert.equal((await createYoutubeClient("k", fetchFn).getLatestUploads("@church", 50)).length, 3);
  });

  it("throws YoutubeApiError without leaking the API key", async () => {
    const fetchFn = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: "API key not valid.", errors: [{ reason: "badRequest" }] } }),
    });
    await assert.rejects(createYoutubeClient("super-secret", fetchFn).getLatestUploads("@church", 5), (err: unknown) => {
      assert.ok(err instanceof YoutubeApiError);
      assert.equal(err.status, 400);
      assert.equal(err.reason, "badRequest");
      assert.doesNotMatch(err.message, /super-secret/);
      return true;
    });
  });

  it("throws when the handle matches no channel", async () => {
    const fetchFn = async () => ({ ok: true, status: 200, json: async () => ({ items: [] }) });
    await assert.rejects(createYoutubeClient("k", fetchFn).getLatestUploads("@nobody", 5), /No YouTube channel found/);
  });
});
