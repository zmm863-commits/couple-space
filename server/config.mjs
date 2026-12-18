// SPDX-License-Identifier: AGPL-3.0-only
import path from "node:path";
import fs from "node:fs";

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  databaseUrl: env.DATABASE_URL || "",
  dataDir: env.DATA_DIR || path.resolve("data"),
  mediaDir: env.MEDIA_DIR || path.resolve("media"),
  downloadsDir: env.DOWNLOADS_DIR || path.resolve("downloads"),
  uploadsDir: env.UPLOADS_DIR || path.resolve(env.DATA_DIR || "data", "uploads"),
  inviteCode: env.INVITE_CODE || "",
  publicBaseUrl: env.PUBLIC_BASE_URL || "",
  jellyfin: {
    url: (env.JELLYFIN_URL || "http://jellyfin:8096").replace(/\/$/, ""),
    apiKey: env.JELLYFIN_API_KEY || "",
    adminUser: env.JELLYFIN_ADMIN_USER || "admin",
    adminPassword: env.JELLYFIN_ADMIN_PASSWORD || "",
  },
  qb: {
    url: (env.QB_URL || "http://qbittorrent:8080").replace(/\/$/, ""),
    username: env.QB_USERNAME || "admin",
    password: env.QB_PASSWORD || "",
  },
};

export function ensureDirs() {
  const dirs = [
    config.dataDir,
    config.uploadsDir,
    config.mediaDir,
    path.join(config.mediaDir, "movies"),
    path.join(config.mediaDir, "music"),
    config.downloadsDir,
  ];
  for (const dir of dirs) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      console.error("[config] mkdir failed", dir, err.message);
    }
  }
}

export const VIDEO_EXT = new Set([".mp4", ".mkv", ".avi", ".mov", ".webm", ".m4v", ".ts", ".flv", ".wmv"]);
export const AUDIO_EXT = new Set([".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".wma"]);
