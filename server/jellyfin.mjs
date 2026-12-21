// SPDX-License-Identifier: AGPL-3.0-only
import { Readable } from "node:stream";
import { config } from "./config.mjs";
import { getSetting, setSetting } from "./db.mjs";

let apiKey = config.jellyfin.apiKey || "";
let ensuring = null;
let adminUserId = "";

async function getAdminUserId() {
  if (adminUserId) return adminUserId;
  adminUserId = (await getSetting("jellyfin_user_id")) || "";
  if (adminUserId) return adminUserId;
  // 优先用 API Key 列出用户；失败则用管理员账号登录获取
  try {
    const res = await jf("/Users");
    if (res.ok) {
      const users = await res.json();
      adminUserId = users[0]?.Id || "";
    }
  } catch {
    /* 继续尝试登录 */
  }
  if (!adminUserId && config.jellyfin.adminPassword) {
    try {
      const authRes = await fetch(config.jellyfin.url + "/Users/AuthenticateByName", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization:
            'MediaBrowser Client="couple-space", Device="server", DeviceId="couple-server", Version="1.0.0"',
        },
        body: JSON.stringify({
          Username: config.jellyfin.adminUser,
          Pw: config.jellyfin.adminPassword,
        }),
      });
      if (authRes.ok) {
        const data = await authRes.json();
        adminUserId = data.User?.Id || "";
      }
    } catch {
      /* 忽略 */
    }
  }
  if (adminUserId) await setSetting("jellyfin_user_id", adminUserId);
  return adminUserId;
}

function authHeaders() {
  return apiKey ? { Authorization: `MediaBrowser Token="${apiKey}"` } : {};
}

async function jf(pathname, options = {}) {
  const headers = { ...(options.headers || {}), ...authHeaders() };
  const res = await fetch(config.jellyfin.url + pathname, { ...options, headers });
  return res;
}

export function getJellyfinApiKey() {
  return apiKey;
}

export async function ensureJellyfin() {
  if (ensuring) return ensuring;
  ensuring = (async () => {
    try {
      if (!apiKey) apiKey = (await getSetting("jellyfin_api_key")) || "";
      if (apiKey) {
        try {
          const check = await jf("/System/Info");
          if (check.ok) {
            await getAdminUserId().catch(() => {});
            return;
          }
        } catch {
          /* 继续走初始化/重试 */
        }
      }
      for (let attempt = 0; attempt < 40; attempt++) {
        try {
          const pubRes = await fetch(config.jellyfin.url + "/System/Info/Public");
          if (!pubRes.ok) throw new Error(`Jellyfin public info ${pubRes.status}`);
          const pub = await pubRes.json();
          if (!pub.StartupWizardCompleted) {
            if (!config.jellyfin.adminPassword) throw new Error("缺少 JELLYFIN_ADMIN_PASSWORD");
            await fetch(config.jellyfin.url + "/Startup/Configuration", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                UICulture: "zh-CN",
                MetadataCountryCode: "CN",
                PreferredMetadataLanguage: "zh",
              }),
            });
            await fetch(config.jellyfin.url + "/Startup/User", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                Name: config.jellyfin.adminUser,
                Password: config.jellyfin.adminPassword,
              }),
            });
            await fetch(config.jellyfin.url + "/Startup/Complete", { method: "POST" });
          }
          const authRes = await fetch(config.jellyfin.url + "/Users/AuthenticateByName", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              Authorization:
                'MediaBrowser Client="couple-space", Device="server", DeviceId="couple-server", Version="1.0.0"',
            },
            body: JSON.stringify({
              Username: config.jellyfin.adminUser,
              Pw: config.jellyfin.adminPassword,
            }),
          });
          if (!authRes.ok) throw new Error(`Jellyfin 登录失败 ${authRes.status}`);
          const authData = await authRes.json();
          const adminToken = authData.AccessToken;
          const adminHeaders = { Authorization: `MediaBrowser Token="${adminToken}"` };

          for (const [name, type, dir] of [
            ["Movies", "movies", "/media/movies"],
            ["Music", "music", "/media/music"],
          ]) {
            const params = new URLSearchParams({
              name,
              collectionType: type,
              paths: dir,
              refreshLibrary: "true",
            });
            await fetch(`${config.jellyfin.url}/Library/VirtualFolders?${params}`, {
              method: "POST",
              headers: adminHeaders,
            });
          }

          await fetch(config.jellyfin.url + "/Auth/Keys?app=couple-space", {
            method: "POST",
            headers: adminHeaders,
          });
          const keysRes = await fetch(config.jellyfin.url + "/Auth/Keys", { headers: adminHeaders });
          const keys = keysRes.ok ? await keysRes.json() : { Items: [] };
          const key =
            (keys.Items || []).find((k) => k.AppName === "couple-space")?.AccessToken ||
            (keys.Items || [])[0]?.AccessToken;
          if (!key) throw new Error("无法创建 Jellyfin API Key");
          apiKey = key;
          await setSetting("jellyfin_api_key", key);
          adminUserId = authData.User?.Id || "";
          if (adminUserId) await setSetting("jellyfin_user_id", adminUserId);
          console.log("[jellyfin] 自动初始化完成");
          return;
        } catch (err) {
          if (attempt === 0) console.warn("[jellyfin] 尚未就绪，重试中:", err.message);
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
      console.error("[jellyfin] 自动初始化失败，稍后可通过重启服务重试");
    } finally {
      ensuring = null;
    }
  })();
  return ensuring;
}

let mediaCache = { at: 0, items: [] };

export async function listMedia(force = false) {
  if (!apiKey) throw new Error("Jellyfin 尚未就绪");
  if (!force && mediaCache.items.length > 0 && Date.now() - mediaCache.at < 8000) {
    return mediaCache.items;
  }
  const params = new URLSearchParams({
    Recursive: "true",
    IncludeItemTypes: "Movie,Audio",
    Fields: "RunTimeTicks,Artists,Album,Genres,MediaSources",
    SortBy: "SortName",
  });
  const res = await jf(`/Items?${params}`);
  if (!res.ok) throw new Error(`Jellyfin ${res.status}`);
  const data = await res.json();
  const items = data.Items || [];
  // Jellyfin 12.x 的列表接口不一定返回 RunTimeTicks，缺失时逐条补查
  const mapped = await Promise.all(
    items.map(async (item) => {
      let ticks = Number(item.RunTimeTicks || 0);
      if (!ticks) {
        try {
          const full = await getItem(item.Id);
          ticks = Number(full.RunTimeTicks || 0);
        } catch {
          /* 忽略单条失败 */
        }
      }
      const hasPrimary = Boolean(item.ImageTags?.Primary);
      const source = (Array.isArray(item.MediaSources) && item.MediaSources[0]) || null;
      const sizeBytes = Number(source?.Size) || 0;
      const bitrate =
        Number(source?.Bitrate) ||
        (sizeBytes > 0 && ticks > 0 ? Math.round((sizeBytes * 8) / (ticks / 10000000)) : 0);
      return {
        id: item.Id,
        type: item.Type === "Audio" ? "music" : "movie",
        title: item.Name,
        durationMs: Math.round(ticks / 10000),
        artist: Array.isArray(item.Artists) ? item.Artists.join(" / ") : "",
        album: item.Album || "",
        imageUrl: hasPrimary ? `/api/media/${item.Id}/image` : null,
        sizeBytes,
        bitrate,
      };
    }),
  );
  mediaCache = { at: Date.now(), items: mapped };
  return mapped;
}

export async function getItem(id) {
  if (!apiKey) throw new Error("Jellyfin 尚未就绪");
  const userId = await getAdminUserId();
  const suffix = userId ? `?userId=${encodeURIComponent(userId)}` : "";
  const res = await jf(`/Items/${encodeURIComponent(id)}${suffix}`);
  if (!res.ok) throw new Error(`Jellyfin ${res.status}`);
  return res.json();
}

export async function streamMedia(id, req, res) {
  if (!apiKey) {
    res.status(503).json({ error: "Jellyfin 尚未就绪" });
    return;
  }
  const item = await getItem(id);
  const isAudio = item.Type === "Audio" || item.MediaType === "Audio";
  const base = isAudio
    ? `${config.jellyfin.url}/Audio/${encodeURIComponent(id)}/stream`
    : `${config.jellyfin.url}/Videos/${encodeURIComponent(id)}/stream`;
  const headers = { ...authHeaders() };
  if (req.headers.range) headers.Range = req.headers.range;
  // 客户端拖动/切换/断开时立即中止上游请求，避免继续占用 NAS 带宽与 Jellyfin 连接
  const upstreamController = new AbortController();
  const abortUpstream = () => {
    try {
      upstreamController.abort();
    } catch {
      /* 忽略 */
    }
  };
  res.on("close", abortUpstream);
  // static=true 表示尽量直接输出原文件（Direct Play），不做转码
  const upstream = await fetch(`${base}?static=true`, { headers, signal: upstreamController.signal });
  if (!upstream.ok && upstream.status !== 206) {
    res.status(upstream.status === 404 ? 404 : 502).json({
      error: `Jellyfin 流请求失败（${upstream.status}）。请确认文件编码为浏览器可直出的格式（H.264/AAC 的 MP4、MP3 等）。`,
    });
    return;
  }
  const outHeaders = {};
  for (const name of [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "content-disposition",
  ]) {
    const value = upstream.headers.get(name);
    if (value) outHeaders[name] = value;
  }
  res.writeHead(upstream.status, outHeaders);
  if (upstream.body) {
    const bodyStream = Readable.fromWeb(upstream.body);
    bodyStream.on("error", () => {
      try {
        res.destroy();
      } catch {
        /* 忽略 */
      }
    });
    res.on("close", () => {
      bodyStream.destroy();
      abortUpstream();
    });
    bodyStream.pipe(res);
  } else {
    res.end();
  }
}

export async function proxyImage(id, req, res) {
  if (!apiKey) {
    res.status(503).end();
    return;
  }
  const upstream = await fetch(
    `${config.jellyfin.url}/Items/${encodeURIComponent(id)}/Images/Primary?maxWidth=600`,
    { headers: authHeaders() },
  );
  if (!upstream.ok) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
  res.setHeader("Cache-Control", "public, max-age=86400");
  const buf = Buffer.from(await upstream.arrayBuffer());
  // 海报/封面可被浏览器私有缓存，切换 tab 不重复回源 Jellyfin
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.end(buf);
}

export async function refreshLibrary() {
  if (!apiKey) return;
  try {
    await jf("/Library/Refresh", { method: "POST" });
  } catch (err) {
    console.error("[jellyfin] refresh failed:", err.message);
  }
}
