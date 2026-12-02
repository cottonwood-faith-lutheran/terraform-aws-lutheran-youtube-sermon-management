import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { createStore, NotFoundError, type DynamoClient } from "../src/lib/store.ts";

/** Records each command's input and answers with queued responses (or throws queued errors). */
class RecordingClient implements DynamoClient {
  inputs: any[] = [];
  private responses: unknown[];

  constructor(responses: unknown[] = []) {
    this.responses = responses;
  }

  async send(command: { input: unknown }) {
    this.inputs.push(command.input);
    const next = this.responses.shift() ?? {};
    if (next instanceof Error) throw next;
    return next;
  }
}

const conditionFailed = () =>
  new ConditionalCheckFailedException({ message: "The conditional request failed", $metadata: {} });

describe("insertIfMissing", () => {
  it("writes the record only when the videoId is new", async () => {
    const client = new RecordingClient([{}]);
    const inserted = await createStore(client, "sermons").insertIfMissing({
      videoId: "abcdefghijk",
      publish: false,
      youtube_upload_date: "2026-11-30",
    });
    assert.equal(inserted, true);
    const input = client.inputs[0];
    assert.equal(input.TableName, "sermons");
    assert.equal(input.ConditionExpression, "attribute_not_exists(videoId)");
    assert.deepEqual(unmarshall(input.Item), { videoId: "abcdefghijk", publish: false, youtube_upload_date: "2026-11-30" });
  });

  it("returns false and changes nothing when the record exists", async () => {
    const client = new RecordingClient([conditionFailed()]);
    assert.equal(await createStore(client, "sermons").insertIfMissing({ videoId: "abcdefghijk", publish: false }), false);
  });

  it("rethrows other errors", async () => {
    const client = new RecordingClient([new Error("throttled")]);
    await assert.rejects(createStore(client, "sermons").insertIfMissing({ videoId: "abcdefghijk", publish: false }), /throttled/);
  });
});

describe("listAll", () => {
  it("follows scan pagination", async () => {
    const client = new RecordingClient([
      { Items: [marshall({ videoId: "aaaaaaaaaaa", publish: true })], LastEvaluatedKey: marshall({ videoId: "aaaaaaaaaaa" }) },
      { Items: [marshall({ videoId: "bbbbbbbbbbb", publish: false })] },
    ]);
    const items = await createStore(client, "sermons").listAll();
    assert.deepEqual(
      items.map((i) => i.videoId),
      ["aaaaaaaaaaa", "bbbbbbbbbbb"],
    );
    assert.deepEqual(unmarshall(client.inputs[1].ExclusiveStartKey), { videoId: "aaaaaaaaaaa" });
  });
});

describe("update", () => {
  it("sets and removes fields on an existing record", async () => {
    const client = new RecordingClient([{ Attributes: marshall({ videoId: "abcdefghijk", publish: true }) }]);
    const result = await createStore(client, "sermons").update("abcdefghijk", {
      set: { preacher: "Pastor Smith", publish: true },
      remove: ["psalm"],
    });
    assert.deepEqual(result, { videoId: "abcdefghijk", publish: true });

    const input = client.inputs[0];
    assert.equal(input.UpdateExpression, "SET #s0 = :s0, #s1 = :s1 REMOVE #r0");
    assert.equal(input.ConditionExpression, "attribute_exists(#videoId)");
    assert.deepEqual(input.ExpressionAttributeNames, { "#videoId": "videoId", "#s0": "preacher", "#s1": "publish", "#r0": "psalm" });
    assert.deepEqual(unmarshall(input.ExpressionAttributeValues), { ":s0": "Pastor Smith", ":s1": true });
  });

  it("sends no attribute values for a removal-only edit", async () => {
    const client = new RecordingClient([{ Attributes: marshall({ videoId: "abcdefghijk", publish: false }) }]);
    await createStore(client, "sermons").update("abcdefghijk", { set: {}, remove: ["psalm"] });
    assert.equal(client.inputs[0].UpdateExpression, "REMOVE #r0");
    assert.equal(client.inputs[0].ExpressionAttributeValues, undefined);
  });

  it("throws NotFoundError for an unknown video", async () => {
    const client = new RecordingClient([conditionFailed()]);
    await assert.rejects(createStore(client, "sermons").update("abcdefghijk", { set: { publish: true }, remove: [] }), NotFoundError);
  });
});
