import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseSermonPatch, toLocalDate, ValidationError } from "../src/lib/sermon.ts";
import { resolveMaxResults } from "../src/lib/sync-request.ts";

describe("parseSermonPatch", () => {
  it("accepts every staff field", () => {
    const patch = parseSermonPatch({
      service_date: " 2026-11-30 ",
      lectionary_year: "C",
      psalm: "Psalm 25:1-10",
      old_testament_reading: "Jeremiah 33:14-16",
      epistle_reading: "1 Thessalonians 3:9-13",
      new_testament_reading: "Luke 21:25-36",
      liturgical_day: "First Sunday of Advent",
      preacher: "Pastor Smith",
      youtube_upload_date: "2026-11-30",
      publish: true,
    });
    assert.deepEqual(patch.remove, []);
    assert.equal(patch.set.service_date, "2026-11-30");
    assert.equal(patch.set.liturgical_day, "First Sunday of Advent");
    assert.equal(patch.set.publish, true);
    assert.equal(Object.keys(patch.set).length, 10);
  });

  it("clears text fields set to null or blank", () => {
    assert.deepEqual(parseSermonPatch({ psalm: null, preacher: "  " }), { set: {}, remove: ["psalm", "preacher"] });
  });

  it("accepts publish alone, including false", () => {
    assert.deepEqual(parseSermonPatch({ publish: false }), { set: { publish: false }, remove: [] });
  });

  const rejected: [string, unknown, RegExp][] = [
    ["a non-object body", [1], /JSON object/],
    ["null", null, /JSON object/],
    ["an unknown field", { color: "red" }, /Unknown field: color/],
    ["a change to the key", { videoId: "abcdefghijk" }, /Unknown field: videoId/],
    ["a prototype key", JSON.parse('{"__proto__":1}'), /Unknown field/],
    ["a non-string text field", { psalm: 23 }, /psalm must be a string/],
    ["an over-long text field", { preacher: "x".repeat(501) }, /at most 500/],
    ["a string publish", { publish: "true" }, /publish must be true or false/],
    ["a null publish", { publish: null }, /publish must be true or false/],
    ["an empty body", {}, /Nothing to update/],
  ];
  for (const [name, body, message] of rejected) {
    it(`rejects ${name}`, () => {
      assert.throws(() => parseSermonPatch(body), (err: unknown) => {
        assert.ok(err instanceof ValidationError);
        assert.match(err.message, message);
        return true;
      });
    });
  }
});

describe("toLocalDate", () => {
  it("uses the local calendar date", () => {
    // 2026-12-01 03:30 UTC is still the evening of Nov 30 in Arizona (UTC-7).
    assert.equal(toLocalDate("2026-12-01T03:30:00Z", "America/Phoenix"), "2026-11-30");
    assert.equal(toLocalDate("2026-12-01T03:30:00Z", "UTC"), "2026-12-01");
  });

  it("rejects an unknown time zone", () => {
    assert.throws(() => toLocalDate("2026-12-01T00:00:00Z", "Mars/Olympus"), RangeError);
  });
});

describe("resolveMaxResults", () => {
  it("uses the value, or the fallback when absent", () => {
    assert.equal(resolveMaxResults(10, 25), 10);
    assert.equal(resolveMaxResults(undefined, 25), 25);
    assert.equal(resolveMaxResults(null, 25), 25);
    assert.equal(resolveMaxResults(500, 25), 500);
  });

  for (const bad of [0, -1, 501, 2.5, "10", Number.NaN]) {
    it(`rejects ${JSON.stringify(bad)}`, () => assert.throws(() => resolveMaxResults(bad, 25), /max_results/));
  }
});
