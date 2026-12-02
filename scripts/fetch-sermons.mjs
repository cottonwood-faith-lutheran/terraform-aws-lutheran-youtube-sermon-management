#!/usr/bin/env node
// Downloads video information from a YouTube channel using the YouTube Data API v3.
//
// Usage:
//   npm run fetch                         # all uploads from the church channel
//   npm run fetch -- --filter sermon      # only videos whose title/description matches
//   npm run fetch -- --max 25             # only the 25 most recent uploads
//   npm run fetch -- --handle @otherchan  # a different channel
//
// The API key is read from the YOUTUBE_API_KEY environment variable (put it in .env).

import { parseArgs } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_HANDLE = "@faithlutherancottonwoodaz7277";
const API = "https://www.googleapis.com/youtube/v3";

const { values: opts } = parseArgs({
  options: {
    handle: { type: "string", default: DEFAULT_HANDLE },
    filter: { type: "string" }, // case-insensitive regex on title + description
    max: { type: "string" }, // max number of uploads to read
    out: { type: "string", default: "output" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (opts.help) {
  console.log(`Usage: node --env-file-if-exists=.env fetch-sermons.mjs [--handle @channel] [--filter regex] [--max N] [--out dir]`);
  process.exit(0);
}

const apiKey = process.env.YOUTUBE_API_KEY;
if (!apiKey) {
  console.error("Missing YOUTUBE_API_KEY. Copy .env.example to .env and paste your API key into it.");
  process.exit(1);
}

const maxVideos = opts.max ? Number.parseInt(opts.max, 10) : Infinity;
if (Number.isNaN(maxVideos) || maxVideos < 1) {
  console.error(`--max must be a positive number, got "${opts.max}"`);
  process.exit(1);
}

let quotaUsed = 0;

async function yt(resource, params) {
  const url = new URL(`${API}/${resource}`);
  for (const [k, v] of Object.entries({ ...params, key: apiKey })) url.searchParams.set(k, v);
  const res = await fetch(url);
  quotaUsed += 1; // every list call used here costs 1 unit
  const body = await res.json();
  if (!res.ok) {
    const err = body.error ?? {};
    const reason = err.errors?.[0]?.reason ?? err.status ?? "unknown";
    throw new Error(`YouTube API ${resource} failed (${res.status} ${reason}): ${err.message ?? JSON.stringify(body)}`);
  }
  return body;
}

// ISO 8601 duration (PT1H2M3S) -> seconds
function durationSeconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? "");
  if (!m) return null;
  const [, d = 0, h = 0, min = 0, s = 0] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

function formatDuration(sec) {
  if (sec == null) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0"))).join(":");
}

function csvCell(v) {
  if (v == null) return "";
  const s = Array.isArray(v) ? v.join("; ") : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  // 1. Look up the channel by handle.
  const chRes = await yt("channels", { part: "snippet,statistics,contentDetails", forHandle: opts.handle });
  const channel = chRes.items?.[0];
  if (!channel) throw new Error(`No channel found for handle ${opts.handle}`);

  console.log(`Channel:  ${channel.snippet.title} (${channel.id})`);
  console.log(`Videos:   ${channel.statistics.videoCount}   Subscribers: ${channel.statistics.subscriberCount ?? "hidden"}   Views: ${channel.statistics.viewCount}`);

  // 2. Walk the channel's "uploads" playlist (1 unit per 50 videos, much cheaper than search).
  const uploadsId = channel.contentDetails.relatedPlaylists.uploads;
  const videoIds = [];
  let pageToken;
  do {
    const page = await yt("playlistItems", {
      part: "contentDetails",
      playlistId: uploadsId,
      maxResults: 50,
      ...(pageToken && { pageToken }),
    });
    for (const item of page.items) {
      if (videoIds.length >= maxVideos) break;
      videoIds.push(item.contentDetails.videoId);
    }
    pageToken = page.nextPageToken;
    process.stdout.write(`\rListing uploads... ${videoIds.length}`);
  } while (pageToken && videoIds.length < maxVideos);
  process.stdout.write("\n");

  // 3. Fetch full details, 50 videos per call.
  const videos = [];
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const res = await yt("videos", {
      part: "snippet,contentDetails,statistics,liveStreamingDetails,status",
      id: batch.join(","),
      maxResults: 50,
    });
    videos.push(...res.items);
    process.stdout.write(`\rFetching details... ${videos.length}/${videoIds.length}`);
  }
  process.stdout.write("\n");

  // 4. Flatten into simple records.
  let records = videos.map((v) => {
    const secs = durationSeconds(v.contentDetails?.duration);
    const thumbs = v.snippet.thumbnails ?? {};
    return {
      id: v.id,
      url: `https://www.youtube.com/watch?v=${v.id}`,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      streamedAt: v.liveStreamingDetails?.actualStartTime ?? null,
      wasLivestream: Boolean(v.liveStreamingDetails),
      liveStatus: v.snippet.liveBroadcastContent, // none | live | upcoming
      privacy: v.status?.privacyStatus,
      durationSeconds: secs,
      duration: formatDuration(secs),
      views: v.statistics?.viewCount != null ? Number(v.statistics.viewCount) : null,
      likes: v.statistics?.likeCount != null ? Number(v.statistics.likeCount) : null,
      comments: v.statistics?.commentCount != null ? Number(v.statistics.commentCount) : null,
      tags: v.snippet.tags ?? [],
      thumbnail: (thumbs.maxres ?? thumbs.high ?? thumbs.medium ?? thumbs.default)?.url ?? null,
      description: v.snippet.description,
    };
  });

  if (opts.filter) {
    const re = new RegExp(opts.filter, "i");
    records = records.filter((r) => re.test(r.title) || re.test(r.description));
    console.log(`Filter /${opts.filter}/i matched ${records.length} of ${videos.length} videos`);
  }

  records.sort((a, b) => (b.streamedAt ?? b.publishedAt).localeCompare(a.streamedAt ?? a.publishedAt));

  // 5. Write JSON + CSV.
  await mkdir(opts.out, { recursive: true });
  const jsonPath = path.join(opts.out, "sermons.json");
  const csvPath = path.join(opts.out, "sermons.csv");
  const fetchedAt = new Date().toISOString();

  await writeFile(
    jsonPath,
    JSON.stringify(
      {
        channel: { id: channel.id, title: channel.snippet.title, handle: opts.handle, statistics: channel.statistics },
        fetchedAt,
        filter: opts.filter ?? null,
        count: records.length,
        videos: records,
      },
      null,
      2,
    ),
  );

  const cols = ["id", "url", "title", "publishedAt", "streamedAt", "wasLivestream", "liveStatus", "privacy", "duration", "durationSeconds", "views", "likes", "comments", "tags", "thumbnail", "description"];
  const csv = [cols.join(","), ...records.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n");
  await writeFile(csvPath, "﻿" + csv + "\r\n"); // BOM so Excel opens UTF-8 correctly

  console.log(`\nWrote ${records.length} videos to ${jsonPath} and ${csvPath}`);
  console.log(`Quota used: ~${quotaUsed} units (of 10,000/day)`);

  console.log("\nMost recent:");
  for (const r of records.slice(0, 5)) {
    console.log(`  ${(r.streamedAt ?? r.publishedAt).slice(0, 10)}  ${r.duration.padStart(8)}  ${r.title}`);
  }
}

main().catch((err) => {
  console.error(`\nError: ${err.message}`);
  if (/API_KEY_INVALID|keyInvalid|badRequest/.test(err.message)) {
    console.error("Check that YOUTUBE_API_KEY in .env is correct and has no extra spaces or quotes.");
  } else if (/accessNotConfigured|SERVICE_DISABLED/.test(err.message)) {
    console.error("Enable 'YouTube Data API v3' for this key's project in the Google Cloud Console.");
  } else if (/API_KEY_SERVICE_BLOCKED|forbidden/i.test(err.message)) {
    console.error("The key's API restrictions may not include YouTube Data API v3.");
  } else if (/quotaExceeded/.test(err.message)) {
    console.error("Daily quota used up; it resets at midnight Pacific Time.");
  }
  process.exit(1);
});
