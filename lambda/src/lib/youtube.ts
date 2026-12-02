/**
 * Read-only YouTube Data API v3 client. Uses an API key (no OAuth), so it
 * only sees public videos.
 *
 * Quota: 1 unit for the channel lookup plus 1 unit per 50 uploads read.
 * Reading the latest 25 uploads costs 2 of the default 10,000 units per day.
 */

const API_BASE = "https://www.googleapis.com/youtube/v3";

export interface Upload {
  videoId: string;
  /** When the video went public on YouTube (ISO 8601); null for a scheduled livestream that hasn't started. */
  publishedAt: string | null;
}

export class YoutubeApiError extends Error {
  readonly status: number;
  readonly reason: string;

  constructor(resource: string, status: number, reason: string, message: string) {
    super(`YouTube API ${resource} failed (${status} ${reason}): ${message}`);
    this.name = "YoutubeApiError";
    this.status = status;
    this.reason = reason;
  }
}

export type FetchFn = (url: string) => Promise<Pick<Response, "ok" | "status" | "json">>;

export function createYoutubeClient(apiKey: string, fetchFn: FetchFn = fetch) {
  async function call(resource: string, params: Record<string, string | number>): Promise<any> {
    const url = new URL(`${API_BASE}/${resource}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    url.searchParams.set("key", apiKey);
    const res = await fetchFn(url.toString());
    const body: any = await res.json();
    if (!res.ok) {
      const error = body?.error ?? {};
      const reason = error.errors?.[0]?.reason ?? error.status ?? "unknown";
      // Never include the URL: it contains the API key.
      throw new YoutubeApiError(resource, res.status, reason, error.message ?? "no message");
    }
    return body;
  }

  /** The channel's most recent public uploads, newest first, at most `maxResults` of them. */
  async function getLatestUploads(handle: string, maxResults: number): Promise<Upload[]> {
    const channels = await call("channels", { part: "contentDetails", forHandle: handle });
    const channel = channels.items?.[0];
    if (!channel) throw new Error(`No YouTube channel found for handle ${handle}`);

    // The uploads playlist is far cheaper than search.list (1 unit vs 100 per page).
    const playlistId: string = channel.contentDetails.relatedPlaylists.uploads;
    const uploads: Upload[] = [];
    let pageToken: string | undefined;
    do {
      const page = await call("playlistItems", {
        part: "contentDetails",
        playlistId,
        maxResults: Math.min(50, maxResults - uploads.length),
        ...(pageToken ? { pageToken } : {}),
      });
      for (const item of page.items ?? []) {
        if (uploads.length >= maxResults) break;
        uploads.push({
          videoId: item.contentDetails.videoId,
          publishedAt: item.contentDetails.videoPublishedAt ?? null,
        });
      }
      pageToken = page.nextPageToken;
    } while (pageToken && uploads.length < maxResults);
    return uploads;
  }

  return { getLatestUploads };
}
