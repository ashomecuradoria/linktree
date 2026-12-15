#!/usr/bin/env node
/**
 * Syncs the latest Instagram posts from the official Instagram Graph API
 * into ./assets/instagram/ and ./instagram-posts.json.
 *
 * Environment variables:
 *   INSTAGRAM_ACCESS_TOKEN  (required) Long-lived Instagram or Meta Graph token
 *   INSTAGRAM_USER_ID       (optional) If set, uses graph.facebook.com/{id}/media;
 *                                      otherwise uses graph.instagram.com/me/media
 *   INSTAGRAM_POST_LIMIT    (optional) Number of posts to fetch (default: 12)
 */

import fs from "node:fs/promises";
import path from "node:path";

const ACCESS_TOKEN = (process.env.INSTAGRAM_ACCESS_TOKEN || "").trim();
const USER_ID = (process.env.INSTAGRAM_USER_ID || "").trim();
const POST_LIMIT = Math.min(Math.max(Number(process.env.INSTAGRAM_POST_LIMIT) || 12, 1), 24);

const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, "assets", "instagram");
const OUTPUT_JSON = path.join(ROOT_DIR, "instagram-posts.json");

if (!ACCESS_TOKEN) {
  console.error("Missing INSTAGRAM_ACCESS_TOKEN environment variable.");
  process.exit(1);
}

function buildApiUrl() {
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
  const base = USER_ID
    ? `https://graph.facebook.com/v21.0/${encodeURIComponent(USER_ID)}/media`
    : "https://graph.instagram.com/me/media";
  const url = new URL(base);
  url.searchParams.set("fields", fields);
  url.searchParams.set("limit", String(POST_LIMIT));
  url.searchParams.set("access_token", ACCESS_TOKEN);
  return url.toString();
}

function extensionFromContentType(contentType = "") {
  const lower = contentType.toLowerCase();
  if (lower.includes("webp")) return ".webp";
  if (lower.includes("png")) return ".png";
  return ".jpg";
}

function extractTitle(caption = "") {
  const firstLine = String(caption)
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean);

  if (!firstLine) return "Curadoria no Instagram";
  const clean = firstLine.replace(/#\S+/g, "").replace(/\s+/g, " ").trim();
  const base = clean || firstLine;
  return base.length > 72 ? `${base.slice(0, 69).trimEnd()}...` : base;
}

function extractKeywords(caption = "") {
  const matches = String(caption).match(/#([\p{L}\p{N}_]+)/gu) || [];
  return [...new Set(matches.map(tag => tag.slice(1).toUpperCase()))].slice(0, 8);
}

async function downloadImage(imageUrl, id) {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error(`Image download failed (${res.status}) for post ${id}`);
  }
  const ext = extensionFromContentType(res.headers.get("content-type") || "");
  const filename = `${id}${ext}`;
  const filePath = path.join(ASSETS_DIR, filename);
  const buffer = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(filePath, buffer);
  return { filename, relativePath: `./assets/instagram/${filename}` };
}

async function main() {
  console.log(`Fetching up to ${POST_LIMIT} Instagram posts...`);
  const res = await fetch(buildApiUrl());
  const payload = await res.json();

  if (!res.ok || payload.error) {
    const msg = payload?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Instagram API error: ${msg}`);
  }

  const rawPosts = Array.isArray(payload.data) ? payload.data : [];
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const keptFiles = new Set();
  const syncedPosts = [];

  for (const post of rawPosts) {
    const sourceImage = post.media_type === "VIDEO" ? post.thumbnail_url : post.media_url;
    if (!sourceImage) continue;

    try {
      const { filename, relativePath } = await downloadImage(sourceImage, post.id);
      keptFiles.add(filename);

      syncedPosts.push({
        id: String(post.id),
        title: extractTitle(post.caption),
        caption: post.caption || "",
        keywords: extractKeywords(post.caption),
        mediaType: post.media_type || "IMAGE",
        image: relativePath,
        permalink: post.permalink || "https://instagram.com/ashome.curadoria",
        timestamp: post.timestamp || null,
      });
    } catch (err) {
      console.warn(`Skipping post ${post.id}: ${err.message}`);
    }
  }

  // Remove stale images from assets/instagram/ so the repo stays lean
  const existingFiles = await fs.readdir(ASSETS_DIR);
  for (const file of existingFiles) {
    if (file === ".gitkeep") continue;
    if (!keptFiles.has(file)) {
      await fs.unlink(path.join(ASSETS_DIR, file));
    }
  }

  const output = {
    updatedAt: new Date().toISOString(),
    posts: syncedPosts,
  };

  await fs.writeFile(OUTPUT_JSON, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Synced ${syncedPosts.length} Instagram posts to instagram-posts.json.`);
}

main().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
