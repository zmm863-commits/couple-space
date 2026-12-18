#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// 双人小窝（couple-space）命令行工具：给人和 AI 编程助手用的自描述诊断 / 入口 / 导出 / 清理入口
// 输出统一为 Key: Value 纯文本，便于直接阅读与解析。
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import https from "node:https";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function readEnv() {
  try {
    const raw = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
    const out = {};
    for (const line of raw.split("\n")) {
      if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    return out;
  } catch {
    return {};
  }
}

function httpsHostname() {
  try {
    const yml = fs.readFileSync(path.join(ROOT, "deploy", "cloudflared", "config.yml"), "utf8");
    const m = yml.match(/^\s*-\s*hostname:\s*(\S+)/m);
    if (m) return m[1];
  } catch {
    /* 忽略 */
  }
  return "couple.ppcat.online";
}

const env = readEnv();
const API_BASE = String(
  process.env.COUPLE_API_BASE || env.PUBLIC_BASE_URL || "http://192.168.3.6:8088",
).replace(/\/$/, "");
const HTTPS_BASE = String(
  process.env.COUPLE_HTTPS_BASE || `https://${httpsHostname()}`,
).replace(/\/$/, "");
const HTTPS_HOST = HTTPS_BASE.replace(/^https?:\/\//, "").split("/")[0];

const args = process.argv.slice(2);
const cmd = args[0] || "help";

function getArg(name) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
}

async function fetchJson(url, { method = "GET", token, body, timeout = 8000 } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function isDnsError(err) {
  const code = err?.cause?.code || err?.code || "";
  return code === "ENOTFOUND" || code === "EAI_AGAIN" || /ENOTFOUND|EAI_AGAIN/.test(String(err?.message || ""));
}

async function httpsProbe() {
  // 1) 直接请求（DNS 正常时）
  try {
    const res = await fetchJson(`${HTTPS_BASE}/api/health`, { timeout: 9000 });
    if (res.status === 200 && res.data?.ok) return { state: "ok", via: "direct" };
    return { state: `http-${res.status}`, via: "direct" };
  } catch (err) {
    if (!isDnsError(err)) return { state: "unreachable", via: "direct" };
  }
  // 2) 本地 DNS 负缓存时：通过 DoH 取 Cloudflare 边缘 IP 再直连（只用于探测）
  try {
    const doh = await fetch(`https://cloudflare-dns.com/dns-query?name=${HTTPS_HOST}&type=A`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(8000),
    });
    const json = await doh.json();
    const ip = (json.Answer || []).find((a) => a.type === 1)?.data;
    if (!ip) return { state: "dns-unresolved", via: "doh" };
    const status = await new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: ip,
          servername: HTTPS_HOST,
          path: "/api/health",
          method: "GET",
          headers: { Host: HTTPS_HOST, "User-Agent": "couple-cli" },
          timeout: 9000,
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        },
      );
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
      req.end();
    });
    return status === 200
      ? { state: "ok", via: `edge ${ip}（本地 DNS 未解析，公网/手机正常）` }
      : { state: `http-${status}`, via: `edge ${ip}` };
  } catch {
    return { state: "dns-unresolved", via: "doh" };
  }
}

function line(key, value) {
  console.log(`${key}: ${value}`);
}

async function cmdStatus() {
  let ok = true;
  line("API", API_BASE);
  try {
    const health = await fetchJson(`${API_BASE}/api/health`);
    line("Health", health.data?.ok ? "ok" : `http-${health.status}`);
    line("Database", health.data?.db === true ? "true" : "false");
    line("Jellyfin", health.data?.jellyfin === true ? "true" : "false");
    line("Qbittorrent", health.data?.qbittorrent === true ? "true" : "false");
    if (!health.data?.ok) ok = false;
  } catch (err) {
    line("Health", "unreachable");
    line("HealthError", String(err?.cause?.code || err?.message || err).slice(0, 120));
    ok = false;
  }
  try {
    const auth = await fetchJson(`${API_BASE}/api/auth/status`);
    line("Registered", auth.data?.initialized ? "true" : "false");
    line("Users", String(auth.data?.userCount ?? "unknown"));
    line("RegistrationOpen", auth.data?.full ? "false" : "true");
  } catch {
    line("Registered", "unknown");
  }
  const probe = await httpsProbe();
  line("HTTPS", probe.state);
  line("HTTPSUrl", HTTPS_BASE);
  line("HTTPSVia", probe.via);
  line("Timestamp", new Date().toISOString());
  if (!ok) process.exitCode = 1;
}

function cmdLinks() {
  const invite = env.INVITE_CODE || "<not set in .env>";
  line("LAN", API_BASE);
  line("HTTPS", HTTPS_BASE);
  if (API_BASE.startsWith("http://")) line("LANNote", "大流量观影/听歌优先用局域网或 IPv6 直连；应用内相机、视频通话、系统通知需要 HTTPS");
  line("Invite", invite);
  line("RegisterHint", `打开 ${HTTPS_BASE} 或 ${API_BASE}；创建账号时填入上面的邀请码`);
  line("QRHint", "登录/注册页底部有二维码；在注册模式填入邀请码后，二维码会自动带上邀请码");
  line("Caution", "邀请码与链接只发给对方本人；不要发到公开群、仓库或工单里");
}

function cmdExport() {
  const name = getArg("--name") || process.env.COUPLE_USER;
  const password = getArg("--password") || process.env.COUPLE_PASSWORD;
  if (!name || !password) {
    console.error("Usage: node scripts/couple-cli.mjs export --name <昵称> --password <口令> [--out <file>]");
    console.error("   或设置环境变量 COUPLE_USER / COUPLE_PASSWORD。密码不会写入输出文件。");
    process.exitCode = 2;
    return;
  }
  return (async () => {
    const login = await fetchJson(`${API_BASE}/api/auth/login`, {
      method: "POST",
      body: { name, password },
    });
    if (login.status !== 200 || !login.data?.token) {
      console.error(`Login: failed (http-${login.status}: ${login.data?.error || "unknown"})`);
      process.exitCode = 1;
      return;
    }
    line("Login", "ok");
    const exported = await fetchJson(`${API_BASE}/api/export`, { token: login.data.token });
    if (exported.status !== 200 || !exported.data) {
      console.error(`Export: failed (http-${exported.status})`);
      process.exitCode = 1;
      return;
    }
    const outDir = path.join(ROOT, "data", "exports");
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
    const out = path.resolve(getArg("--out") || path.join(outDir, `couple-space-export-${stamp}.json`));
    const text = JSON.stringify(exported.data, null, 2);
    fs.writeFileSync(out, text);
    line("Export", path.relative(ROOT, out));
    line("Bytes", String(Buffer.byteLength(text)));
    for (const [label, key] of [
      ["Messages", "messages"],
      ["Photos", "photos"],
      ["CoupleDates", "coupleDates"],
      ["Wishes", "wishes"],
      ["Diaries", "diaries"],
      ["Capsules", "capsules"],
      ["DailyAnswers", "dailyAnswers"],
      ["ActivityDraws", "activityDraws"],
      ["LoveTreeWaterings", "loveTreeWaterings"],
    ]) {
      line(label, String(Array.isArray(exported.data[key]) ? exported.data[key].length : 0));
    }
    line("Caution", "导出文件包含聊天/回忆/胶囊内容，不要提交到 git 或公开分享");
  })();
}

function portOpen(host, port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function cmdReset() {
  if (!args.includes("--yes")) {
    line("Reset", "skipped");
    line("Usage", "node scripts/couple-cli.mjs reset --yes");
    line("Effect", "清空用户/会话/聊天/弹幕/回忆/Phase 3 数据与上传文件；保留媒体库与下载记录；重置爱情树与 push_* 标记");
    line("Requirement", "先临时给 postgres 加 192.168.3.6:55432:5432 端口并部署（见 docs/极空间部署指南.md）");
    process.exitCode = 2;
    return;
  }
  const open = await portOpen("192.168.3.6", 55432);
  if (!open) {
    line("Reset", "failed");
    line("Reason", "Postgres 维护端口 192.168.3.6:55432 未开放");
    line("Next", "在 docker-compose.yml 的 postgres 服务临时加 ports: 192.168.3.6:55432:5432 → 部署 → 重试本命令 → 移除端口 → 重新部署 → 重启 app");
    process.exitCode = 1;
    return;
  }
  const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "reset-test-data.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
  });
  line("Reset", result.status === 0 ? "ok" : "failed");
  line("Next", "移除 postgres 临时端口并重新部署，然后重启 app（清掉内存里的房间/在线状态）");
  if (result.status !== 0) process.exitCode = 1;
}

function cmdHelp() {
  console.log(`双人小窝 couple-space CLI

Usage: node scripts/couple-cli.mjs <command> [options]

Commands:
  status                  Key: Value 诊断：API/数据库/Jellyfin/qBittorrent/注册状态/HTTPS 入口
  links                   打印局域网与 HTTPS 入口、邀请码、注册提示（仅发给对方本人）
  export --name <昵称> --password <口令> [--out <file>]
                          通过 API 导出 JSON（含聊天/照片/回忆/胶囊等），默认写到 data/exports/
  reset --yes             清理测试数据（需临时开放 Postgres 192.168.3.6:55432 维护端口）
  help                    显示本帮助

Environment:
  COUPLE_API_BASE         覆盖 API 地址（默认取 .env 的 PUBLIC_BASE_URL 或 http://192.168.3.6:8088）
  COUPLE_HTTPS_BASE       覆盖 HTTPS 地址（默认取 deploy/cloudflared/config.yml 的 hostname）
  COUPLE_USER / COUPLE_PASSWORD   export 的登录凭据

输出约定：每行一个 "Key: Value"；错误用非零退出码并在 stderr 说明。
详见项目根目录 SKILL.md 与 docs/开发周期-005-TailRemote可复用评估与落地.md。`);
}

if (cmd === "status") await cmdStatus();
else if (cmd === "links") cmdLinks();
else if (cmd === "export") await cmdExport();
else if (cmd === "reset") await cmdReset();
else if (cmd === "help" || cmd === "--help" || cmd === "-h") cmdHelp();
else {
  console.error(`Unknown command: ${cmd}`);
  cmdHelp();
  process.exitCode = 2;
}
