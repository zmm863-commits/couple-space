// SPDX-License-Identifier: AGPL-3.0-only
// 验证「种子完成 → 自动入库 → Jellyfin 扫描」链路：
// 用 demo.mp4 现场生成一个种子，文件预置在下载目录让 qBittorrent 校验完成，再通过后端上传种子。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "http://127.0.0.1:3100";
const NAME = "demo-import.mp4";

const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
const env = Object.fromEntries(
  envText
    .split("\n")
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);

function bencode(v) {
  if (typeof v === "number") return Buffer.from(`i${v}e`);
  if (typeof v === "string") v = Buffer.from(v);
  if (Buffer.isBuffer(v)) return Buffer.concat([Buffer.from(`${v.length}:`), v]);
  if (Array.isArray(v)) return Buffer.concat([Buffer.from("l"), ...v.map(bencode), Buffer.from("e")]);
  const keys = Object.keys(v).sort();
  return Buffer.concat([
    Buffer.from("d"),
    ...keys.flatMap((k) => [bencode(k), bencode(v[k])]),
    Buffer.from("e"),
  ]);
}

async function login() {
  for (const [name, password] of [
    ["小明", "test1234"],
    ["小红", "test1234"],
  ]) {
    const res = await fetch(BASE + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, password }),
    });
    if (res.ok) return (await res.json()).token;
  }
  throw new Error("无法登录测试用户");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const token = await login();
  const headers = { Authorization: `Bearer ${token}` };

  // 1. 准备文件与种子
  const src = path.join(ROOT, "pocs/sync-danmaku/public/media/demo.mp4");
  const downloadsFile = path.join(ROOT, "downloads", NAME);
  const mediaFile = path.join(ROOT, "media", "movies", NAME);
  fs.copyFileSync(src, downloadsFile);
  const data = fs.readFileSync(downloadsFile);
  const pieceLength = 262144;
  const pieces = [];
  for (let i = 0; i < data.length; i += pieceLength) {
    pieces.push(crypto.createHash("sha1").update(data.subarray(i, i + pieceLength)).digest());
  }
  const info = { name: NAME, "piece length": pieceLength, pieces: Buffer.concat(pieces), length: data.length };
  const torrent = bencode({ announce: "http://192.168.3.6:1/announce", info });
  const infoHash = crypto.createHash("sha1").update(bencode(info)).digest("hex");
  console.log("种子已生成，infoHash =", infoHash);

  // 2. 上传种子到后端
  const form = new FormData();
  form.append("file", new Blob([torrent], { type: "application/x-bittorrent" }), `${NAME}.torrent`);
  form.append("mediaType", "movie");
  const upload = await fetch(BASE + "/api/downloads/torrent", { method: "POST", headers, body: form });
  const uploadData = await upload.json();
  console.log("上传种子:", upload.status, JSON.stringify(uploadData));
  if (!upload.ok) throw new Error("上传种子失败");

  // 3. 轮询任务状态直到 imported
  let task = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    const list = await fetch(BASE + "/api/downloads", { headers }).then((r) => r.json());
    task = list.items.find((t) => t.hash === infoHash || (t.name || "").includes("demo-import"));
    if (task) {
      console.log(`  [${i + 1}s] status=${task.status} progress=${Math.round((task.progress || 0) * 100)}%`);
    }
    if (task && task.status === "imported") break;
  }
  if (!task || task.status !== "imported") {
    throw new Error(`任务未完成入库: ${JSON.stringify(task)}`);
  }
  if (!fs.existsSync(mediaFile)) throw new Error("媒体库中未找到入库文件");
  console.log("入库文件存在:", mediaFile);

  // 4. 等待 Jellyfin 扫描并查询媒体库
  let found = false;
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const media = await fetch(BASE + "/api/media", { headers }).then((r) => r.json());
    if ((media.items || []).some((m) => m.title === "demo-import")) {
      found = true;
      break;
    }
  }
  if (!found) throw new Error("Jellyfin 未扫描到入库的媒体");
  console.log("Jellyfin 已扫描到新入库的媒体 demo-import");

  // 5. 清理测试数据
  await fetch(`${BASE}/api/downloads/${task.id}`, { method: "DELETE", headers });
  await sleep(500);
  fs.rmSync(mediaFile, { force: true });
  fs.rmSync(downloadsFile, { force: true });
  console.log("测试数据已清理（已删除任务与测试文件，Jellyfin 会按计划刷新）");
}

main().catch((err) => {
  console.error("测试失败:", err.message);
  process.exit(1);
});
