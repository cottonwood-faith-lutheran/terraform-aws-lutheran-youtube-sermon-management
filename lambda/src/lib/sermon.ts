/**
 * A sermon record: one item per YouTube video in the sermons table, keyed by
 * videoId. Staff fill in the fields after the sync adds the video.
 */

/** Free-text fields staff can edit. */
export const TEXT_FIELDS = [
  "recorded_date",
  "lectionary_year",
  "psalm",
  "old_testament_reading",
  "epistle_reading",
  "new_testament_reading",
  "title",
  "preacher",
  "type",
  "youtube_upload_date",
] as const;

export type TextField = (typeof TEXT_FIELDS)[number];

/** channel is the YouTube handle the video came from: set by the sync, read-only in the API. */
export type Sermon = { videoId: string; publish: boolean; channel?: string } & Partial<Record<TextField, string>>;

/** The type given to new records; staff change it for one-off messages. */
export const DEFAULT_TYPE = "sermon";

const MAX_TEXT_LENGTH = 500;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** A validated edit. A text field set to "" is cleared; the attribute stays on the item. */
export type SermonPatch = Partial<Omit<Sermon, "videoId" | "channel">>;

/**
 * An unpublished record with every attribute present, blank where unknown, so
 * all of them show up as columns when browsing the table.
 */
export function newSermon(videoId: string, channel: string, youtubeUploadDate = ""): Sermon {
  const blanks = Object.fromEntries(TEXT_FIELDS.map((field) => [field, ""])) as Record<TextField, string>;
  return { videoId, publish: false, channel, ...blanks, type: DEFAULT_TYPE, youtube_upload_date: youtubeUploadDate };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates a PATCH body, e.g.
 *   { "recorded_date": "2026-11-30", "preacher": "Pastor Smith", "publish": true }
 * Text fields are trimmed; null or an empty string clears a text field.
 * publish must be true or false. Unknown and read-only fields (videoId, channel) are rejected.
 */
export function parseSermonPatch(body: unknown): SermonPatch {
  if (!isPlainObject(body)) throw new ValidationError("Request body must be a JSON object");

  const patch: SermonPatch = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === "publish") {
      if (typeof value !== "boolean") throw new ValidationError("publish must be true or false");
      patch.publish = value;
      continue;
    }
    if (!(TEXT_FIELDS as readonly string[]).includes(key)) throw new ValidationError(`Unknown field: ${key}`);
    const field = key as TextField;
    if (value === null) {
      patch[field] = "";
      continue;
    }
    if (typeof value !== "string") throw new ValidationError(`${field} must be a string`);
    const trimmed = value.trim();
    if (trimmed.length > MAX_TEXT_LENGTH) {
      throw new ValidationError(`${field} must be at most ${MAX_TEXT_LENGTH} characters`);
    }
    patch[field] = trimmed;
  }

  if (Object.keys(patch).length === 0) {
    throw new ValidationError("Nothing to update");
  }
  return patch;
}

/** An ISO 8601 timestamp as a YYYY-MM-DD date in the given IANA time zone. */
export function toLocalDate(iso: string, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}
