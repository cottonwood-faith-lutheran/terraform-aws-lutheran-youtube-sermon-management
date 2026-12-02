// Test doubles shared by the handler tests.
import type { Sermon, SermonPatch } from "../src/lib/sermon.ts";
import { NotFoundError, type SermonStore } from "../src/lib/store.ts";
import type { FetchFn } from "../src/lib/youtube.ts";

/** In-memory SermonStore with the same semantics as the DynamoDB one. */
export class FakeStore implements SermonStore {
  items = new Map<string, Sermon>();

  constructor(items: Sermon[] = []) {
    for (const item of items) this.items.set(item.videoId, structuredClone(item));
  }

  async insertIfMissing(sermon: Sermon): Promise<boolean> {
    if (this.items.has(sermon.videoId)) return false;
    this.items.set(sermon.videoId, structuredClone(sermon));
    return true;
  }

  async listAll(): Promise<Sermon[]> {
    return [...this.items.values()].map((item) => structuredClone(item));
  }

  async get(videoId: string): Promise<Sermon | null> {
    const item = this.items.get(videoId);
    return item ? structuredClone(item) : null;
  }

  async update(videoId: string, patch: SermonPatch): Promise<Sermon> {
    const item = this.items.get(videoId);
    if (!item) throw new NotFoundError(videoId);
    Object.assign(item, patch.set);
    for (const field of patch.remove) delete item[field];
    return structuredClone(item);
  }
}

export interface FakeUpload {
  videoId: string;
  publishedAt?: string;
}

/**
 * Fake YouTube Data API serving a channel whose uploads playlist holds `uploads`
 * (newest first), honoring maxResults and paging. Records every requested URL.
 */
export function fakeYoutube(uploads: FakeUpload[]) {
  const urls: URL[] = [];
  const fetchFn: FetchFn = async (raw: string) => {
    const url = new URL(raw);
    urls.push(url);
    const resource = url.pathname.split("/").pop();
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

    if (resource === "channels") {
      return ok({ items: [{ id: "UCchannel", contentDetails: { relatedPlaylists: { uploads: "UUchannel" } } }] });
    }
    if (resource === "playlistItems") {
      const start = Number(url.searchParams.get("pageToken") ?? 0);
      const size = Number(url.searchParams.get("maxResults") ?? 5);
      const page = uploads.slice(start, start + size);
      const next = start + size < uploads.length ? String(start + size) : undefined;
      return ok({
        items: page.map((u) => ({
          contentDetails: { videoId: u.videoId, ...(u.publishedAt ? { videoPublishedAt: u.publishedAt } : {}) },
        })),
        ...(next ? { nextPageToken: next } : {}),
      });
    }
    return { ok: false, status: 404, json: async () => ({ error: { message: "not found" } }) };
  };
  return { fetchFn, urls };
}

/** An 11-character YouTube-style ID from a number. */
export function vid(n: number): string {
  return `vid${String(n).padStart(8, "0")}`;
}
