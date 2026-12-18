// SPDX-License-Identifier: AGPL-3.0-only
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
});

pool.on("error", (err) => {
  console.error("[db] pool error:", err.message);
});

export function query(text, params) {
  return pool.query(text, params);
}

export async function initDb() {
  if (!config.databaseUrl) {
    throw new Error("缺少 DATABASE_URL 环境变量");
  }
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await pool.query(sql);
  await pool.query(
    "insert into room_state(id, media_id, media_type, playing, position_ms, playback_rate, anchor_server_time_ms, revision) values(1, null, null, false, 0, 1, $1, 0) on conflict(id) do nothing",
    [Date.now()],
  );
  await pool.query("insert into game_state(id, game, state) values(1, null, '{}'::jsonb) on conflict(id) do nothing");
}

export async function getSetting(key) {
  const r = await query("select value from settings where key = $1", [key]);
  return r.rows[0]?.value ?? null;
}

export async function setSetting(key, value) {
  await query(
    "insert into settings(key, value) values($1, $2) on conflict(key) do update set value = excluded.value",
    [key, String(value)],
  );
}
