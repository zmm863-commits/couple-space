// SPDX-License-Identifier: AGPL-3.0-only
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import { config, ensureDirs } from "./config.mjs";
import { query, initDb, pool } from "./db.mjs";
import {
  authMiddleware,
  optionalAuth,
  registerUser,
  loginUser,
  deleteSession,
  getUserCount,
  listUsers,
  getInviteCode,
} from "./auth.mjs";
import { ensureJellyfin, listMedia, streamMedia, proxyImage } from "./jellyfin.mjs";
import {
  addDownloadSource,
  addTorrentFile,
  listDownloads,
  removeDownloadTask,
  listRssRules,
  checkRssRules,
  startQbPolling,
  stopQbPolling,
} from "./qbittorrent.mjs";
import { initGameState } from "./games.mjs";
import { attachWebSocket, initRoom } from "./ws.mjs";
import { registerMemoryRoutes } from "./memories.mjs";
import { registerExtraRoutes } from "./extras.mjs";
import { registerSootheRoutes } from "./soothe.mjs";
import { registerStudioRoutes } from "./studio.mjs";
import { initPushScheduler } from "./push.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const app = express();

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: "2mb" }));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image|audio|video)\//.test(file.mimetype || "");
    cb(ok ? null : new Error("只支持图片、音频或视频文件"), ok);
  },
});

const uploadTorrent = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isValidMediaId(id) {
  return typeof id === "string" && /^[a-zA-Z0-9]{16,64}$/.test(id);
}

function mapMessage(row) {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name,
    kind: row.kind,
    text: row.text,
    attachment: row.attachment,
    createdAt: row.created_at,
  };
}

// —— 健康检查 ——
app.get("/api/health", async (_req, res) => {
  const status = { ok: true, db: false, jellyfin: false, qbittorrent: false, time: new Date().toISOString() };
  try {
    await query("select 1");
    status.db = true;
  } catch {
    /* 忽略 */
  }
  try {
    const r = await fetch(config.jellyfin.url + "/System/Info/Public", {
      signal: AbortSignal.timeout(3000),
    });
    status.jellyfin = r.ok;
  } catch {
    /* 忽略 */
  }
  try {
    const r = await fetch(config.qb.url + "/api/v2/app/version", {
      signal: AbortSignal.timeout(3000),
    });
    status.qbittorrent = r.ok || r.status === 401 || r.status === 403;
  } catch {
    /* 忽略 */
  }
  res.json(status);
});

// —— 认证 ——
app.get(
  "/api/auth/status",
  asyncRoute(async (_req, res) => {
    const count = await getUserCount();
    res.json({ initialized: count > 0, userCount: count, full: count >= 2 });
  }),
);

app.post(
  "/api/auth/register",
  asyncRoute(async (req, res) => {
    const result = await registerUser(req.body || {});
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.cookie("couple_session", result.token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 30 * 24 * 3600 * 1000,
    });
    res.json(result);
  }),
);

app.post(
  "/api/auth/login",
  asyncRoute(async (req, res) => {
    const result = await loginUser(req.body || {});
    if (result.error) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.cookie("couple_session", result.token, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 30 * 24 * 3600 * 1000,
    });
    res.json(result);
  }),
);

app.post(
  "/api/auth/logout",
  authMiddleware,
  asyncRoute(async (req, res) => {
    await deleteSession(req.token);
    res.clearCookie("couple_session");
    res.json({ ok: true });
  }),
);

app.get(
  "/api/auth/me",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const users = await listUsers();
    const partner = users.find((u) => u.id !== req.user.id) || null;
    res.json({
      user: { id: req.user.id, name: req.user.name },
      partner: partner ? { id: partner.id, name: partner.name } : null,
    });
  }),
);

// —— 聊天记录 ——
app.get(
  "/api/chat",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const before = req.query.before ? Number(req.query.before) : null;
    const params = [limit];
    let where = "";
    if (Number.isFinite(before) && before > 0) {
      params.push(before);
      where = "where m.id < $2";
    }
    const r = await query(
      `select m.id, m.author_id, m.kind, m.text, m.attachment, m.created_at, u.name as author_name
       from messages m join users u on u.id = m.author_id
       ${where} order by m.id desc limit $1`,
      params,
    );
    res.json({ items: r.rows.reverse().map(mapMessage) });
  }),
);

// —— 上传 ——
app.post("/api/upload", authMiddleware, upload.single("file"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "没有收到文件" });
    return;
  }
  const mime = req.file.mimetype || "";
  const kind = mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : "file";
  res.json({ url: `/uploads/${req.file.filename}`, kind, size: req.file.size });
});

app.use(
  "/uploads",
  optionalAuth,
  (req, res, next) => {
    if (!req.user) {
      res.status(401).end();
      return;
    }
    next();
  },
  express.static(config.uploadsDir, { maxAge: "7d", index: false }),
);

// —— 媒体库（Jellyfin） ——
app.get(
  "/api/media",
  authMiddleware,
  asyncRoute(async (_req, res) => {
    try {
      const items = await listMedia();
      res.json({ items });
    } catch (err) {
      res.json({ items: [], error: err.message });
    }
  }),
);

app.get(
  "/api/media/:id/image",
  optionalAuth,
  asyncRoute(async (req, res) => {
    if (!req.user) {
      res.status(401).end();
      return;
    }
    if (!isValidMediaId(req.params.id)) {
      res.status(400).end();
      return;
    }
    await proxyImage(req.params.id, req, res);
  }),
);

app.get(
  "/api/media/:id/stream",
  optionalAuth,
  asyncRoute(async (req, res) => {
    if (!req.user) {
      res.status(401).json({ error: "未登录" });
      return;
    }
    if (!isValidMediaId(req.params.id)) {
      res.status(400).json({ error: "无效的媒体 ID" });
      return;
    }
    try {
      await streamMedia(req.params.id, req, res);
    } catch (err) {
      if (!res.headersSent) res.status(502).json({ error: err.message });
      else res.end();
    }
  }),
);

// —— 下载（qBittorrent + RSS） ——
app.get(
  "/api/downloads",
  authMiddleware,
  asyncRoute(async (_req, res) => {
    res.json({ items: await listDownloads() });
  }),
);

app.post(
  "/api/downloads",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { source, mediaType } = req.body || {};
    try {
      const result = await addDownloadSource(source, mediaType);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }),
);

app.post(
  "/api/downloads/torrent",
  authMiddleware,
  uploadTorrent.single("file"),
  asyncRoute(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: "没有收到种子文件" });
      return;
    }
    try {
      const result = await addTorrentFile(req.file.buffer, req.file.originalname, req.body.mediaType);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }),
);

app.delete(
  "/api/downloads/:id",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const result = await removeDownloadTask(Number(req.params.id), req.query.deleteFiles === "1");
    if (result.error) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  }),
);

app.get(
  "/api/rss-rules",
  authMiddleware,
  asyncRoute(async (_req, res) => {
    res.json({ items: await listRssRules() });
  }),
);

app.post(
  "/api/rss-rules",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const { name, feedUrl, keywords, exclude, mediaType, enabled } = req.body || {};
    if (!String(name || "").trim() || !/^https?:\/\//i.test(String(feedUrl || ""))) {
      res.status(400).json({ error: "请填写规则名称和 http(s) 开头的 RSS 地址" });
      return;
    }
    const r = await query(
      "insert into rss_rules(name, feed_url, keywords, exclude, media_type, enabled) values($1,$2,$3,$4,$5,$6) returning *",
      [
        String(name).trim().slice(0, 80),
        String(feedUrl).trim().slice(0, 500),
        String(keywords || "").slice(0, 300),
        String(exclude || "").slice(0, 300),
        mediaType === "music" ? "music" : "movie",
        enabled !== false,
      ],
    );
    res.json({ item: r.rows[0] });
  }),
);

app.patch(
  "/api/rss-rules/:id",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const id = Number(req.params.id);
    const { enabled, keywords, exclude } = req.body || {};
    const r = await query(
      `update rss_rules set
         enabled = coalesce($1, enabled),
         keywords = coalesce($2, keywords),
         exclude = coalesce($3, exclude)
       where id = $4 returning *`,
      [
        typeof enabled === "boolean" ? enabled : null,
        typeof keywords === "string" ? keywords.slice(0, 300) : null,
        typeof exclude === "string" ? exclude.slice(0, 300) : null,
        id,
      ],
    );
    if (r.rowCount === 0) {
      res.status(404).json({ error: "规则不存在" });
      return;
    }
    res.json({ item: r.rows[0] });
  }),
);

app.delete(
  "/api/rss-rules/:id",
  authMiddleware,
  asyncRoute(async (req, res) => {
    await query("delete from rss_rules where id = $1", [Number(req.params.id)]);
    res.json({ ok: true });
  }),
);

app.post(
  "/api/rss-rules/:id/check",
  authMiddleware,
  asyncRoute(async (req, res) => {
    const results = await checkRssRules(Number(req.params.id));
    res.json({ results });
  }),
);

// —— 回忆模块：相册 / 纪念日 / 愿望清单 / 日记 ——
registerMemoryRoutes(app, { asyncRoute });
registerExtraRoutes(app, { asyncRoute });
registerSootheRoutes(app, { asyncRoute });
registerStudioRoutes(app, { asyncRoute });

// —— 数据导出 ——
app.get(
  "/api/export",
  authMiddleware,
  asyncRoute(async (_req, res) => {
    const messages = await query(
      "select m.id, m.author_id, u.name as author_name, m.kind, m.text, m.attachment, m.created_at from messages m join users u on u.id = m.author_id order by m.id",
    );
    const danmaku = await query("select * from danmaku order by id");
    const downloads = await query("select * from download_tasks order by id");
    const rssRules = await query("select * from rss_rules order by id");
    const photos = await query(
      "select p.id, p.url, p.caption, p.author_id, u.name as author_name, p.created_at from photos p join users u on u.id = p.author_id order by p.id",
    );
    const coupleDates = await query("select * from couple_dates order by id");
    const wishes = await query("select * from wishes order by id");
    const diaries = await query("select * from diaries order by id");
    const capsules = await query("select * from time_capsules order by id");
    const dailyAnswers = await query("select * from daily_answers order by id");
    const activityDraws = await query("select * from activity_draws order by id");
    const loveTreeWaterings = await query("select * from love_tree_waterings order by id");
    res.setHeader("Content-Disposition", 'attachment; filename="couple-space-export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      messages: messages.rows,
      danmaku: danmaku.rows,
      downloads: downloads.rows,
      rssRules: rssRules.rows,
      photos: photos.rows,
      coupleDates: coupleDates.rows,
      wishes: wishes.rows,
      diaries: diaries.rows,
      capsules: capsules.rows,
      dailyAnswers: dailyAnswers.rows,
      activityDraws: activityDraws.rows,
      loveTreeWaterings: loveTreeWaterings.rows,
    });
  }),
);

// —— 静态前端与 SPA fallback ——
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, { index: false, maxAge: "1h" }));
}

app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    next();
    return;
  }
  if (req.path.startsWith("/api") || req.path.startsWith("/uploads") || req.path.startsWith("/ws")) {
    next();
    return;
  }
  const indexPath = path.join(publicDir, "index.html");
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res
      .status(503)
      .type("text/plain; charset=utf-8")
      .send("前端尚未构建：请在 web/ 目录执行 npm run build，把产物放到 server/public/。");
  }
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "接口不存在" });
});

app.use((err, _req, res, next) => {
  console.error("[http] error:", err.message);
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(err.status || 500).json({ error: err.message || "服务端错误" });
});

async function main() {
  await initDb();
  ensureDirs();
  await initRoom();
  await initGameState();
  const inviteCode = await getInviteCode();
  console.log(`[couple-space] 邀请码: ${inviteCode}`);

  const server = http.createServer(app);
  const ws = attachWebSocket(server);
  ensureJellyfin().catch((err) => console.error("[jellyfin] 初始化异常:", err.message));
  startQbPolling();
  initPushScheduler();

  server.listen(config.port, "0.0.0.0", () => {
    console.log(`[couple-space] 服务已启动: http://0.0.0.0:${config.port}`);
  });

  const shutdown = () => {
    ws.close();
    stopQbPolling();
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error("[couple-space] 启动失败:", err);
  process.exit(1);
});
