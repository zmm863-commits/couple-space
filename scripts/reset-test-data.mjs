// SPDX-License-Identifier: AGPL-3.0-only
// 清理测试产生的业务数据（保留媒体文件与已入库的下载记录）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(__dirname, "..", ".env"), "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);
const pool = new pg.Pool({
  connectionString: `postgres://${env.POSTGRES_USER}:${env.POSTGRES_PASSWORD}@192.168.3.6:55432/${env.POSTGRES_DB}`,
});
await pool.query(
  "truncate table sessions, messages, danmaku, rss_seen, rss_rules, users, photos, photo_likes, photo_comments, studio_uses, couple_dates, wishes, diaries, time_capsules, daily_answers, push_subscriptions, activity_draws, love_tree, love_tree_waterings, soothe_cards restart identity cascade",
);
await pool.query("insert into love_tree(id) values(1) on conflict (id) do nothing");
await pool.query("delete from settings where key like 'push_%'").catch(() => {});
await pool.query(
  `update room_state set media_id = null, media_type = null, media_title = null, media_artist = null,
     media_duration_ms = null, playing = false, position_ms = 0, playback_rate = 1,
     anchor_server_time_ms = $1, revision = 0, host_id = null where id = 1`,
  [Date.now()],
);
await pool.query("update game_state set game = null, state = '{}'::jsonb where id = 1");
const uploads = path.join(__dirname, "..", "data", "uploads");
fs.rmSync(uploads, { recursive: true, force: true });
fs.mkdirSync(uploads, { recursive: true });
console.log("测试数据已清理：用户/会话/聊天/弹幕/RSS/房间状态/游戏状态/上传文件/回忆与 Phase 3 数据（爱情树已重置）/哄哄台阶卡");
await pool.end();
