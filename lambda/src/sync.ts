/**
 * Sync Lambda: reads the channel's latest uploads from YouTube and adds any
 * video not yet in the sermons table as a new record with publish = false and
 * every other attribute present, blank until staff fill it in.
 * Existing records are never changed, so staff edits are safe.
 *
 * Event: { "max_results": 25 } -- how many of the latest uploads to check.
 * The EventBridge schedule sends it; without it, DEFAULT_MAX_RESULTS is used.
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { newSermon, toLocalDate } from "./lib/sermon.ts";
import { createStore, type SermonStore } from "./lib/store.ts";
import { resolveMaxResults } from "./lib/sync-request.ts";
import { createYoutubeClient, type FetchFn } from "./lib/youtube.ts";

export interface SyncEvent {
  max_results?: unknown;
}

export interface SyncSummary {
  checked: number;
  inserted: number;
  insertedVideoIds: string[];
}

export interface SyncDependencies {
  store: SermonStore;
  getApiKey: () => Promise<string>;
  channelHandle: string;
  defaultMaxResults: number;
  /** IANA time zone for youtube_upload_date, e.g. "America/Phoenix". */
  timeZone: string;
  fetchFn?: FetchFn;
}

export function createSyncHandler(deps: SyncDependencies) {
  // Fail on a bad time zone at cold start rather than halfway through a run.
  toLocalDate(new Date(0).toISOString(), deps.timeZone);

  return async (event?: SyncEvent | null): Promise<SyncSummary> => {
    const maxResults = resolveMaxResults(event?.max_results, deps.defaultMaxResults);
    const youtube = createYoutubeClient(await deps.getApiKey(), deps.fetchFn);
    const uploads = await youtube.getLatestUploads(deps.channelHandle, maxResults);

    const insertedVideoIds: string[] = [];
    for (const upload of uploads) {
      const uploadDate = upload.publishedAt ? toLocalDate(upload.publishedAt, deps.timeZone) : "";
      const sermon = newSermon(upload.videoId, deps.channelHandle, uploadDate);
      if (await deps.store.insertIfMissing(sermon)) insertedVideoIds.push(upload.videoId);
    }

    const summary: SyncSummary = { checked: uploads.length, inserted: insertedVideoIds.length, insertedVideoIds };
    console.info("Sync complete", summary);
    return summary;
  };
}

/** Reads a SecureString parameter once per execution environment; retries after a failure. */
export function cachedParameter(ssm: Pick<SSMClient, "send">, name: string): () => Promise<string> {
  let cached: Promise<string> | undefined;
  return () => {
    cached ??= ssm
      .send(new GetParameterCommand({ Name: name, WithDecryption: true }))
      .then((result) => {
        const value = result.Parameter?.Value?.trim();
        if (!value) throw new Error(`SSM parameter ${name} is empty`);
        return value;
      })
      .catch((err: unknown) => {
        cached = undefined;
        throw err;
      });
    return cached;
  };
}

// Created once per execution environment and reused across warm invocations.
export const handler = createSyncHandler({
  store: createStore(new DynamoDBClient({}), process.env.SERMONS_TABLE ?? ""),
  getApiKey: cachedParameter(new SSMClient({}), process.env.YOUTUBE_API_KEY_PARAMETER ?? ""),
  channelHandle: process.env.YOUTUBE_CHANNEL_HANDLE ?? "",
  defaultMaxResults: Number(process.env.DEFAULT_MAX_RESULTS ?? 25),
  timeZone: process.env.TIME_ZONE || "UTC",
});
