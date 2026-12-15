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
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Load local .env file if present (for local testing; GitHub Actions uses Secrets)
function loadLocalEnv() {
  const envPath = path.join(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

const ACCESS_TOKEN = (process.env.INSTAGRAM_ACCESS_TOKEN || "").trim();
const USER_ID = (process.env.INSTAGRAM_USER_ID || "").trim();
const POST_LIMIT = Math.min(Math.max(Number(process.env.INSTAGRAM_POST_LIMIT) || 12, 1), 24);

const ROOT_DIR = process.cwd();
const ASSETS_DIR = path.join(ROOT_DIR, "assets", "instagram");
const OUTPUT_JSON = path.join(ROOT_DIR, "instagram-posts.json");

if (!ACCESS_TOKEN) {
  console.error("Missing INSTAGRAM_ACCESS_TOKEN environment variable (or .env entry).");
  process.exit(1);
}

async function resolveInstagramUserIdFromFacebookToken() {
  // 1. Unified Login / Business Integration System User (preferred)
  const assignedUrl = new URL("https://graph.facebook.com/v21.0/me/assigned_instagram_accounts");
  assignedUrl.searchParams.set("fields", "id,username");
  assignedUrl.searchParams.set("access_token", ACCESS_TOKEN);

  const assignedRes = await fetch(assignedUrl);
  const assignedPayload = await assignedRes.json();

  if (assignedRes.ok && Array.isArray(assignedPayload.data) && assignedPayload.data.length > 0) {
    const ig = assignedPayload.data[0];
    console.log(`Resolved Instagram account @${ig.username || ig.id} (ID: ${ig.id}) via /me/assigned_instagram_accounts.`);
    return ig.id;
  }

  // 2. Fallback: Classic Facebook Login via linked Facebook Page
  const pagesUrl = new URL("https://graph.facebook.com/v21.0/me/accounts");
  pagesUrl.searchParams.set("fields", "id,name,instagram_business_account{id,username}");
  pagesUrl.searchParams.set("access_token", ACCESS_TOKEN);

  const pagesRes = await fetch(pagesUrl);
  const pagesPayload = await pagesRes.json();

  if (!pagesRes.ok || pagesPayload.error) {
    const msg = pagesPayload?.error?.message || assignedPayload?.error?.message || `HTTP ${pagesRes.status}`;
    throw new Error(`Facebook Graph API error while finding Instagram account: ${msg}`);
  }

  const pages = Array.isArray(pagesPayload.data) ? pagesPayload.data : [];
  const match = pages.find(p => p.instagram_business_account && p.instagram_business_account.id);
  if (!match) {
    throw new Error(
      "Could not find an assigned or linked Instagram Business/Creator account for this token. " +
      "Check /me/assigned_instagram_accounts with --debug or assign your Instagram account in Meta Business Portfolio."
    );
  }

  const ig = match.instagram_business_account;
  console.log(`Resolved Instagram account @${ig.username || ig.id} (ID: ${ig.id}) via Facebook Page "${match.name}".`);
  return ig.id;
}

async function buildApiUrl() {
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
  let base;

  if (USER_ID) {
    base = `https://graph.facebook.com/v21.0/${encodeURIComponent(USER_ID)}/media`;
  } else if (ACCESS_TOKEN.startsWith("EAA")) {
    const resolvedId = await resolveInstagramUserIdFromFacebookToken();
    base = `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedId)}/media`;
  } else {
    base = "https://graph.instagram.com/me/media";
  }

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

async function debugToken() {
  const endpoints = [
    ["fb /me", "https://graph.facebook.com/v21.0/me?fields=id,name"],
    ["fb /me/permissions", "https://graph.facebook.com/v21.0/me/permissions"],
    ["fb /me/assigned_instagram_accounts", "https://graph.facebook.com/v21.0/me/assigned_instagram_accounts?fields=id,username"],
    ["fb /me/accounts", "https://graph.facebook.com/v21.0/me/accounts?fields=id,name,instagram_business_account{id,username}"],
    ["ig /me", "https://graph.instagram.com/v21.0/me?fields=id,username,account_type"],
  ];
  if (USER_ID) {
    endpoints.push([`fb /${USER_ID}`, `https://graph.facebook.com/v21.0/${encodeURIComponent(USER_ID)}?fields=id,username`]);
    endpoints.push([`ig /${USER_ID}`, `https://graph.instagram.com/v21.0/${encodeURIComponent(USER_ID)}?fields=id,username`]);
  }
  for (const [label, rawUrl] of endpoints) {
    const u = new URL(rawUrl);
    u.searchParams.set("access_token", ACCESS_TOKEN);
    const res = await fetch(u);
    const body = await res.json();
    console.log(`\n[${label}] HTTP ${res.status}`);
    console.log(JSON.stringify(body, null, 2));
  }
}

async function main() {
  if (process.argv.includes("--debug")) {
    await debugToken();
    return;
  }

  console.log(`Fetching up to ${POST_LIMIT} Instagram posts...`);
  const apiUrl = await buildApiUrl();
  const res = await fetch(apiUrl);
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
