/**
 * Admin API Lambda for an API Gateway HTTP API (payload format 2.0).
 *
 *   GET   {prefix}/sermons               list records, newest first (query: publish=true|false)
 *   GET   {prefix}/sermons/{videoId}     one record
 *   PATCH {prefix}/sermons/{videoId}     edit fields (see parseSermonPatch)
 *   POST  {prefix}/sermons/sync          check YouTube for new videos now (asynchronous);
 *                                        optional body { "max_results": 50 }
 *
 * Routing matches the end of the request path, so it works under any route
 * prefix or stage. Authentication belongs to the API Gateway authorizer; when
 * REQUIRED_GROUP is set, the handler also requires that group in the caller's
 * JWT `cognito:groups` claim.
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { parseSermonPatch, ValidationError, type Sermon } from "./lib/sermon.ts";
import { createStore, NotFoundError, type SermonStore } from "./lib/store.ts";
import { MAX_RESULTS_LIMIT, resolveMaxResults } from "./lib/sync-request.ts";

// YouTube video IDs are 11 characters of [A-Za-z0-9_-].
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export interface ApiDependencies {
  store: SermonStore;
  /** Starts the sync Lambda without waiting for it. */
  startSync: (event: { max_results?: number }) => Promise<void>;
  /** When set, callers must be in this Cognito group. */
  requiredGroup?: string;
}

function json(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(body),
  };
}

function error(statusCode: number, message: string) {
  return json(statusCode, { error: message });
}

type Claims = Record<string, unknown>;

/** JWT claims from an HTTP API JWT authorizer, or the context of a Lambda authorizer. */
function getClaims(event: APIGatewayProxyEventV2): Claims {
  const authorizer = (event.requestContext as { authorizer?: Record<string, any> }).authorizer;
  return authorizer?.jwt?.claims ?? authorizer?.lambda ?? {};
}

/**
 * HTTP API JWT authorizers flatten list claims to a string like "[admin members]";
 * Lambda authorizers may pass a real array or a comma-separated string.
 */
export function parseGroups(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== "string") return [];
  return raw
    .replace(/^\[|\]$/g, "")
    .split(/[\s,]+/)
    .filter(Boolean);
}

function actorFrom(claims: Claims): string {
  for (const key of ["email", "cognito:username", "username", "sub"]) {
    const value = claims[key];
    if (typeof value === "string" && value) return value;
  }
  return "unknown";
}

function parseBody(event: APIGatewayProxyEventV2, required: boolean): unknown {
  if (!event.body) {
    if (required) throw new ValidationError("Request body is required");
    return undefined;
  }
  const text = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError("Request body is not valid JSON");
  }
}

/** Newest first by recorded date, then YouTube upload date; records with neither go last. */
function sortNewestFirst(a: Sermon, b: Sermon): number {
  const dateOf = (s: Sermon) => s.recorded_date ?? s.youtube_upload_date ?? "";
  return dateOf(b).localeCompare(dateOf(a)) || a.videoId.localeCompare(b.videoId);
}

export function createApiHandler(deps: ApiDependencies) {
  async function listSermons(event: APIGatewayProxyEventV2) {
    const publish = event.queryStringParameters?.publish;
    if (publish !== undefined && publish !== "true" && publish !== "false") {
      throw new ValidationError("publish must be true or false");
    }
    const sermons = (await deps.store.listAll())
      .filter((s) => publish === undefined || String(s.publish) === publish)
      .sort(sortNewestFirst);
    return json(200, { count: sermons.length, sermons });
  }

  async function startSync(event: APIGatewayProxyEventV2, claims: Claims) {
    const body = parseBody(event, false);
    if (body !== undefined && (typeof body !== "object" || body === null || Array.isArray(body))) {
      throw new ValidationError("Request body must be a JSON object");
    }
    const maxResults = (body as { max_results?: unknown } | undefined)?.max_results;
    if (maxResults !== undefined) {
      try {
        resolveMaxResults(maxResults, 0);
      } catch {
        throw new ValidationError(`max_results must be a whole number from 1 to ${MAX_RESULTS_LIMIT}`);
      }
    }
    await deps.startSync(maxResults === undefined ? {} : { max_results: maxResults as number });
    console.info("Sync started", { by: actorFrom(claims), maxResults });
    return json(202, { status: "started" });
  }

  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const method = event.requestContext?.http?.method ?? "";
    const path = (event.rawPath ?? "").replace(/\/+$/, "");

    try {
      const claims = getClaims(event);
      if (deps.requiredGroup && !parseGroups(claims["cognito:groups"]).includes(deps.requiredGroup)) {
        return error(403, `Requires membership in the ${deps.requiredGroup} group`);
      }

      if (/\/sermons$/.test(path)) {
        return method === "GET" ? await listSermons(event) : error(405, "Method not allowed");
      }

      // Before the {videoId} match: "sync" would otherwise be read as a video ID.
      if (/\/sermons\/sync$/.test(path)) {
        return method === "POST" ? await startSync(event, claims) : error(405, "Method not allowed");
      }

      const match = /\/sermons\/([^/]+)$/.exec(path);
      if (match) {
        const videoId = decodeURIComponent(match[1]);
        if (!VIDEO_ID.test(videoId)) return error(400, "Invalid video ID");
        if (method === "GET") {
          const sermon = await deps.store.get(videoId);
          return sermon ? json(200, sermon) : error(404, `Sermon ${videoId} not found`);
        }
        if (method === "PATCH") {
          const sermon = await deps.store.update(videoId, parseSermonPatch(parseBody(event, true)));
          console.info("Sermon updated", { videoId, by: actorFrom(claims) });
          return json(200, sermon);
        }
        return error(405, "Method not allowed");
      }

      return error(404, "Not found");
    } catch (err) {
      if (err instanceof ValidationError) return error(400, err.message);
      if (err instanceof NotFoundError) return error(404, err.message);
      if (err instanceof URIError) return error(400, "Invalid path encoding");
      console.error("Unhandled error", { method, path }, err);
      return error(500, "Internal server error");
    }
  };
}

const lambdaClient = new LambdaClient({});
const syncFunctionName = process.env.SYNC_FUNCTION_NAME ?? "";

// Created once per execution environment and reused across warm invocations.
export const handler = createApiHandler({
  store: createStore(new DynamoDBClient({}), process.env.SERMONS_TABLE ?? ""),
  startSync: async (event) => {
    await lambdaClient.send(
      new InvokeCommand({
        FunctionName: syncFunctionName,
        InvocationType: "Event",
        Payload: Buffer.from(JSON.stringify(event)),
      }),
    );
  },
  requiredGroup: process.env.REQUIRED_GROUP?.trim() || undefined,
});
