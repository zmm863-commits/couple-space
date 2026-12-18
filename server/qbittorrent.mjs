// SPDX-License-Identifier: AGPL-3.0-only
import fsp from "node:fs/promises";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import { config, VIDEO_EXT, AUDIO_EXT } from "./config.mjs";
import { query } from "./db.mjs";
import { refreshLibrary } from "./jellyfin.mjs";

let sid = null;
let syncing = false;
let pollTimers = [];

async function qbLogin() {
  if (!config.qb.password) throw new Error("缺少 QB_PASSWORD 环境变量");
  const body = new URLSearchParams({
    username: config.qb.username,
    password: config.qb.password,
  });
  const res = await fetch(`${config.qb.url}/api/v2/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: `${config.qb.url}/`,
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const cookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  // qBittorrent 5.x 的会话 Cookie 名形如 QBT_SID_8080，旧版是 SID
  const match = /(?:^|;\s*)((?:QBT_)?SID(?:_\d+)?)=([^;]+)/.exec(cookies.join(";"));
  if (!match) {
    const text = await res.text().catch(() => "");
    throw new Error(`qBittorrent 登录失败 (${res.status}) ${text.slice(0, 80)}`);
  }
  sid = `${match[1]}=${match[2]}`;
}

async function qbFetch(pathname, options = {}) {
  if (!sid) await qbLogin();
  const doFetch = () =>
    fetch(`${config.qb.url}${pathname}`, {
      ...options,
      headers: { ...(options.headers || {}), ...(sid ? { Cookie: sid } : {}) },
      signal: options.signal || AbortSignal.timeout(15000),
    });
  let res = await doFetch();
  if (res.status === 401 || res.status === 403) {
    sid = null;
    await qbLogin();
    res = await doFetch();
  }
  return res;
}

function normalizeMediaType(value) {
  return value === "music" ? "music" : "movie";
}

function guessMediaType(name = "") {
  const ext = path.extname(String(name)).toLowerCase();
  if (AUDIO_EXT.has(ext)) return "music";
  if (VIDEO_EXT.has(ext)) return "movie";
  if (/音乐|music|专辑|album|歌|ost|原声/i.test(String(name))) return "music";
  return "movie";
}

export async function addMagnet(source, mediaType = "movie") {
  const magnet = String(source || "").trim();
  if (!/^magnet:\?/i.test(magnet)) throw new Error("磁力链接格式不正确");
  const body = new URLSearchParams({ urls: magnet, savepath: "/downloads" });
  const res = await qbFetch("/api/v2/torrents/add", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await res.text();
  // 重复添加（任务已在 qBittorrent 中）视为成功：不重复入队，稍后同步已有任务
  const duplicate = res.status === 409 || /already|exists|duplicate/i.test(text);
  if (duplicate) {
    setTimeout(() => syncTorrents().catch(() => {}), 400);
    return { ok: true, existing: true };
  }
  if (!res.ok || /Fails|Invalid/i.test(text)) {
    throw new Error(`qBittorrent 添加失败: ${text.slice(0, 80) || res.status}`);
  }
  await query(
    "insert into download_tasks(source, source_type, media_type, status) values($1, 'magnet', $2, 'queued')",
    [magnet, normalizeMediaType(mediaType)],
  );
  setTimeout(() => syncTorrents().catch(() => {}), 1200);
  return { ok: true };
}

export async function addTorrentFile(buffer, filename, mediaType = "movie") {
  const form = new FormData();
  form.append(
    "torrents",
    new Blob([buffer], { type: "application/x-bittorrent" }),
    filename || "upload.torrent",
  );
  form.append("savepath", "/downloads");
  const res = await qbFetch("/api/v2/torrents/add", { method: "POST", body: form });
  const text = await res.text();
  const duplicate = res.status === 409 || /already|exists|duplicate/i.test(text);
  if (duplicate) {
    setTimeout(() => syncTorrents().catch(() => {}), 400);
    return { ok: true, existing: true };
  }
  if (!res.ok || /Fails|Invalid/i.test(text)) {
    throw new Error(`qBittorrent 添加种子失败: ${text.slice(0, 80) || res.status}`);
  }
  await query(
    "insert into download_tasks(source, source_type, media_type, status) values($1, 'torrent', $2, 'queued')",
    [filename || "upload.torrent", normalizeMediaType(mediaType)],
  );
  setTimeout(() => syncTorrents().catch(() => {}), 1200);
  return { ok: true };
}

export async function addTorrentUrl(url, mediaType = "movie") {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`种子下载失败 (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 20 * 1024 * 1024) throw new Error("种子文件过大");
  const name = path.basename(new URL(url).pathname) || "remote.torrent";
  return addTorrentFile(buf, name, mediaType);
}

export async function addDownloadSource(source, mediaType = "movie") {
  const value = String(source || "").trim();
  if (!value) throw new Error("请填写磁力链接或种子地址");
  if (/^magnet:\?/i.test(value)) return addMagnet(value, mediaType);
  if (/^https?:\/\//i.test(value)) return addTorrentUrl(value, mediaType);
  throw new Error("只支持 magnet: 磁力链接或 http(s) 种子地址");
}

async function collectMediaFiles(target) {
  const out = [];
  const stat = await fsp.stat(target).catch(() => null);
  if (!stat) return out;
  if (stat.isFile()) {
    const ext = path.extname(target).toLowerCase();
    if (VIDEO_EXT.has(ext) || AUDIO_EXT.has(ext)) out.push(target);
    return out;
  }
  if (!stat.isDirectory()) return out;
  const entries = await fsp.readdir(target, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectMediaFiles(full)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXT.has(ext) || AUDIO_EXT.has(ext)) out.push(full);
    }
  }
  return out;
}

async function uniquePath(dest) {
  const exists = async (p) =>
    fsp
      .access(p)
      .then(() => true)
      .catch(() => false);
  if (!(await exists(dest))) return dest;
  const dir = path.dirname(dest);
  const ext = path.extname(dest);
  const base = path.basename(dest, ext);
  for (let i = 1; i < 1000; i++) {
    const candidate = path.join(dir, `${base}.${i}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
  return dest;
}

async function importTorrent(torrent, task) {
  const rawContent = torrent.content_path || torrent.save_path;
  if (!rawContent) return;
  let localPath = String(rawContent);
  if (localPath.startsWith("/downloads/")) {
    localPath = path.join(config.downloadsDir, localPath.slice("/downloads/".length));
  } else if (localPath === "/downloads") {
    localPath = config.downloadsDir;
  }
  const files = await collectMediaFiles(localPath);
  if (files.length === 0) {
    await query(
      "update download_tasks set status = 'imported', error = $1, updated_at = now() where id = $2",
      ["未找到可入库的媒体文件", task.id],
    );
    return;
  }
  const exts = files.map((f) => path.extname(f).toLowerCase());
  const hasVideo = exts.some((e) => VIDEO_EXT.has(e));
  const hasAudio = exts.some((e) => AUDIO_EXT.has(e));
  const mediaType = hasVideo ? "movie" : hasAudio ? "music" : task.media_type;
  const targetRoot = path.join(config.mediaDir, mediaType === "music" ? "music" : "movies");
  await fsp.mkdir(targetRoot, { recursive: true });
  const rootStat = await fsp.stat(localPath);
  let imported = 0;
  for (const src of files) {
    let destRel;
    if (rootStat.isFile()) {
      destRel = path.basename(src);
    } else {
      const rel = path.relative(localPath, src);
      destRel = rel.startsWith("..") ? path.basename(src) : rel;
    }
    let dest = path.join(targetRoot, destRel);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    dest = await uniquePath(dest);
    try {
      // 同一存储内用硬链接：不额外占空间，同时保留原下载文件用于做种
      await fsp.link(src, dest);
    } catch {
      await fsp.copyFile(src, dest);
    }
    imported += 1;
  }
  await query(
    "update download_tasks set status = 'imported', save_path = $1, progress = 1, error = null, updated_at = now() where id = $2",
    [targetRoot, task.id],
  );
  console.log(`[downloads] 已入库 ${imported} 个文件 -> ${targetRoot}`);
  await refreshLibrary();
}

export async function syncTorrents() {
  if (syncing) return;
  syncing = true;
  try {
    const res = await qbFetch("/api/v2/torrents/info");
    if (!res.ok) throw new Error(`qBittorrent ${res.status}`);
    const torrents = await res.json();
    for (const t of torrents) {
      const hash = String(t.hash || "");
      if (!hash) continue;
      const progress = Number(t.progress) || 0;
      const done = progress >= 1;
      const state = String(t.state || "");
      let status = "downloading";
      if (done) status = "completed";
      else if (/error|missingFiles/i.test(state)) status = "error";
      let existing = await query(
        "select id, status, media_type from download_tasks where hash = $1",
        [hash],
      );
      if (existing.rowCount === 0) {
        // 新任务：优先按磁力链接关联，其次关联最早的待处理种子记录
        let pending = { rows: [] };
        if (t.magnet_uri) {
          pending = await query(
            "select id, media_type from download_tasks where hash is null and source = $1 order by id limit 1",
            [t.magnet_uri],
          );
        }
        if (pending.rowCount === 0) {
          pending = await query(
            "select id, media_type from download_tasks where hash is null order by id limit 1",
          );
        }
        if (pending.rowCount > 0) {
          const p = pending.rows[0];
          await query(
            "update download_tasks set hash = $1, name = $2, progress = $3, size = $4, status = $5, updated_at = now() where id = $6",
            [hash, t.name || null, progress, t.size || null, status, p.id],
          );
          existing = { rows: [{ id: p.id, status, media_type: p.media_type }] };
        } else {
          const mediaType = guessMediaType(t.name);
          const inserted = await query(
            "insert into download_tasks(hash, name, source, source_type, media_type, status, progress, size) values($1, $2, $3, 'torrent', $4, $5, $6, $7) returning id",
            [hash, t.name || null, t.magnet_uri || t.name || null, mediaType, status, progress, t.size || null],
          );
          existing = { rows: [{ id: inserted.rows[0].id, status, media_type: mediaType }] };
        }
      }
      const task = existing.rows[0];
      if (task.status === "imported") {
        await query(
          "update download_tasks set name = coalesce($1, name), progress = $2, size = coalesce($3, size), updated_at = now() where id = $4",
          [t.name || null, progress, t.size || null, task.id],
        );
        continue;
      }
      await query(
        "update download_tasks set name = coalesce($1, name), progress = $2, size = coalesce($3, size), status = $4, updated_at = now() where id = $5",
        [t.name || null, progress, t.size || null, status, task.id],
      );
      if (status === "completed") {
        await importTorrent(t, task);
      }
    }
    // 清理 qBittorrent 中已不存在但仍在队列的下载任务（保留 imported）
    const hashes = new Set(torrents.map((t) => String(t.hash || "")));
    const active = await query(
      "select id, hash from download_tasks where hash is not null and status in ('queued','downloading','completed','error')",
    );
    for (const row of active.rows) {
      if (!hashes.has(row.hash)) {
        await query("update download_tasks set status = 'removed', updated_at = now() where id = $1", [
          row.id,
        ]);
      }
    }
  } catch (err) {
    // qBittorrent 暂时不可用时只记录，不打断服务
    if (!String(err.message).includes("fetch failed")) {
      console.warn("[downloads] sync failed:", err.message);
    }
  } finally {
    syncing = false;
  }
}

export async function removeDownloadTask(id, deleteFiles = false) {
  const r = await query("select id, hash from download_tasks where id = $1", [id]);
  if (r.rowCount === 0) return { error: "任务不存在" };
  const task = r.rows[0];
  if (task.hash) {
    try {
      await qbFetch("/api/v2/torrents/delete", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          hashes: task.hash,
          deleteFiles: deleteFiles ? "true" : "false",
        }),
      });
    } catch (err) {
      console.warn("[downloads] remove from qB failed:", err.message);
    }
  }
  await query("delete from download_tasks where id = $1", [id]);
  return { ok: true };
}

export async function listDownloads() {
  const r = await query("select * from download_tasks order by id desc limit 200");
  return r.rows;
}

// —— RSS 自动下载规则 ——
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
});

function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function textOf(value) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "object") {
    return String(value["#text"] ?? value["@_href"] ?? value["@_url"] ?? "");
  }
  return "";
}

function findMagnet(text) {
  const m = /magnet:\?[^\s"'<>]+/i.exec(String(text || ""));
  return m ? m[0] : null;
}

function parseFeed(xml) {
  const parsed = xmlParser.parse(xml);
  const items = [];
  const rssItems = asArray(parsed?.rss?.channel?.item);
  for (const item of rssItems) {
    items.push({
      title: textOf(item.title),
      guid: textOf(item.guid) || textOf(item.link) || textOf(item.title),
      link: textOf(item.link),
      enclosure: textOf(item.enclosure?.["@_url"] ?? item.enclosure?.url),
      description: textOf(item.description) || textOf(item["content:encoded"]),
    });
  }
  const atomEntries = asArray(parsed?.feed?.entry);
  for (const entry of atomEntries) {
    const links = asArray(entry.link);
    const href =
      textOf(links.find((l) => l?.["@_rel"] === "enclosure") || links[0]) || textOf(entry.link);
    items.push({
      title: textOf(entry.title),
      guid: textOf(entry.id) || href || textOf(entry.title),
      link: href,
      enclosure: textOf(entry.link?.find?.(() => true)?.["@_href"] ?? ""),
      description: textOf(entry.summary) || textOf(entry.content),
    });
  }
  return items;
}

async function checkRule(rule) {
  const feedRes = await fetch(rule.feed_url, {
    signal: AbortSignal.timeout(25000),
    headers: { "User-Agent": "couple-space/1.0" },
  });
  if (!feedRes.ok) throw new Error(`RSS 请求失败 ${feedRes.status}`);
  const text = await feedRes.text();
  if (text.length > 5 * 1024 * 1024) throw new Error("RSS 内容过大");
  const items = parseFeed(text);
  const keywords = String(rule.keywords || "")
    .split(/[,，]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const excludes = String(rule.exclude || "")
    .split(/[,，]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  let added = 0;
  let lastError = null;
  for (const item of items) {
    if (added >= 10) break;
    const title = item.title || "";
    const lower = title.toLowerCase();
    if (keywords.length && !keywords.some((k) => lower.includes(k))) continue;
    if (excludes.some((k) => lower.includes(k))) continue;
    const source =
      findMagnet(item.link) ||
      findMagnet(item.enclosure) ||
      findMagnet(item.description) ||
      (/^https?:\/\//i.test(item.link) && /\.torrent(\?|$)/i.test(item.link) ? item.link : null) ||
      (/^https?:\/\//i.test(item.enclosure) && /\.torrent(\?|$)/i.test(item.enclosure)
        ? item.enclosure
        : null);
    if (!source) continue;
    const guid = String(item.guid || title || source).slice(0, 500);
    const seen = await query("select 1 from rss_seen where rule_id = $1 and guid = $2", [
      rule.id,
      guid,
    ]);
    if (seen.rowCount > 0) continue;
    try {
      if (/^magnet:/i.test(source)) await addMagnet(source, rule.media_type);
      else await addTorrentUrl(source, rule.media_type);
      await query("insert into rss_seen(rule_id, guid) values($1, $2) on conflict do nothing", [
        rule.id,
        guid,
      ]);
      added += 1;
    } catch (err) {
      lastError = err.message;
    }
  }
  await query(
    "update rss_rules set last_checked = now(), last_error = $1 where id = $2",
    [lastError, rule.id],
  );
  return { added, total: items.length, error: lastError };
}

export async function checkRssRules(ruleId = null) {
  const rules = ruleId
    ? (await query("select * from rss_rules where id = $1", [ruleId])).rows
    : (await query("select * from rss_rules where enabled = true order by id")).rows;
  const results = [];
  for (const rule of rules) {
    try {
      const r = await checkRule(rule);
      results.push({ ruleId: rule.id, ...r });
    } catch (err) {
      await query("update rss_rules set last_checked = now(), last_error = $1 where id = $2", [
        err.message,
        rule.id,
      ]);
      results.push({ ruleId: rule.id, added: 0, error: err.message });
    }
  }
  return results;
}

export async function listRssRules() {
  const r = await query("select * from rss_rules order by id desc");
  return r.rows;
}

export function startQbPolling() {
  syncTorrents().catch(() => {});
  pollTimers.push(setInterval(() => syncTorrents().catch(() => {}), 5000));
  pollTimers.push(setInterval(() => checkRssRules().catch(() => {}), 15 * 60 * 1000));
  setTimeout(() => checkRssRules().catch(() => {}), 20000).unref?.();
  for (const timer of pollTimers) timer.unref?.();
}

export function stopQbPolling() {
  for (const timer of pollTimers) clearInterval(timer);
  pollTimers = [];
}
