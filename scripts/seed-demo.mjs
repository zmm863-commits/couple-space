#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// 生成演示数据（用于移动端外观验收/截图与手工体验；不要在正式数据上运行）
// 前置：测试用户小明/小红可登录（或由本脚本用 .env 的 INVITE_CODE 注册）；运行后请用 reset-test-data.mjs 清理
// 用法：node scripts/seed-demo.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, ".env"), "utf8")
    .split("\n")
    .filter((l) => l && !l.trim().startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const API = (process.env.SEED_API_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const WS_URL = API.replace(/^http/, "ws") + "/ws";
const PASSWORD = process.env.TEST_PASSWORD || "test1234";
const INVITE = env.INVITE_CODE || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(pathname, { method = "GET", token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(API + pathname, { method, headers, body: payload });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function ensureUser(name) {
  const login = await call("/api/auth/login", { method: "POST", body: { name, password: PASSWORD } });
  if (login.status === 200 && login.data?.token) return login.data;
  const reg = await call("/api/auth/register", {
    method: "POST",
    body: { name, password: PASSWORD, inviteCode: INVITE },
  });
  if (reg.status === 200 && reg.data?.token) return reg.data;
  throw new Error(`无法登录/注册 ${name}：${reg.status} ${JSON.stringify(reg.data)}`);
}

function ensureImage(file, colors) {
  if (fs.existsSync(file)) return;
  const [c0, c1, c2, c3] = colors;
  execFileSync(
    "ffmpeg",
    [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i",
      `gradients=s=900x1200:c0=${c0}:c1=${c1}:c2=${c2}:c3=${c3}:x0=0:y0=0:x1=900:y1=1200:nb_colors=4`,
      "-frames:v", "1", "-q:v", "3", file,
    ],
    { stdio: "ignore" },
  );
}

async function upload(token, file, mime) {
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(file)], { type: mime }), path.basename(file));
  const r = await call("/api/upload", { method: "POST", token, form });
  if (r.status !== 200 || !r.data?.url) throw new Error(`上传失败 ${file}：${r.status} ${JSON.stringify(r.data)}`);
  return r.data.url;
}

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    const messages = [];
    ws.on("message", (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()));
      } catch {
        /* 忽略 */
      }
    });
    ws.once("open", () => setTimeout(() => resolve({ ws, messages }), 900));
    ws.once("error", reject);
  });
}

function lastRoomState(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].type === "room:state") return messages[i];
  }
  return null;
}

async function main() {
  const A = await ensureUser("小明");
  const B = await ensureUser("小红");
  console.log("Users: ok (小明、小红)");

  ensureImage("/tmp/demo-1.jpg", ["0x0f172a", "0x7c3aed", "0xf472b6", "0xfbbf24"]);
  ensureImage("/tmp/demo-2.jpg", ["0x0c4a6e", "0x0ea5e9", "0x22d3ee", "0xfde68a"]);
  ensureImage("/tmp/demo-3.jpg", ["0x14532d", "0x16a34a", "0x86efac", "0xfef08a"]);
  ensureImage("/tmp/demo-4.jpg", ["0x1e1b4b", "0xbe185d", "0xf97316", "0xfde68a"]);
  const videoFile = "/tmp/demo-video.mp4";
  if (!fs.existsSync(videoFile)) {
    execFileSync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=480x320:rate=15:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", videoFile],
      { stdio: "ignore" },
    );
  }

  const demos = [
    { file: "/tmp/demo-1.jpg", caption: "窗外的晚霞，像不像你喜欢的颜色？", by: A },
    { file: "/tmp/demo-2.jpg", caption: "海边捡到的贝壳", by: B },
    { file: "/tmp/demo-3.jpg", caption: "周末一起做的早餐", by: A },
    { file: "/tmp/demo-4.jpg", caption: "巷子口那家常去的店", by: B },
  ];
  const photoUrls = [];
  for (const d of demos) {
    const url = await upload(d.by.token, d.file, "image/jpeg");
    const r = await call("/api/photos", { method: "POST", token: d.by.token, body: { url, caption: d.caption } });
    if (r.status !== 200) throw new Error("发布照片失败：" + JSON.stringify(r.data));
    photoUrls.push({ id: r.data.photo.id, url, caption: d.caption });
    await sleep(120);
  }
  const videoUrl = await upload(B.token, videoFile, "video/mp4");
  await call("/api/photos", { method: "POST", token: B.token, body: { url: videoUrl, caption: "一起拍的两秒小片段", mediaType: "video" } });
  // 收藏两张（小明收藏晚霞，小红收藏贝壳）
  await call(`/api/photos/${photoUrls[0].id}`, { method: "PATCH", token: A.token, body: { favorite: true } });
  await call(`/api/photos/${photoUrls[1].id}`, { method: "PATCH", token: B.token, body: { favorite: true } });
  console.log("Photos: 4 images + 1 video, 2 favorites");

  const dates = [
    { kind: "together", title: "在一起的第一天", date: "2024-05-20" },
    { kind: "birthday", title: "小红的生日", date: "2025-03-08" },
    { kind: "custom", title: "第一次约会", date: "2024-06-01" },
  ];
  for (const d of dates) await call("/api/couple/dates", { method: "POST", token: A.token, body: d });
  console.log("Dates: 3");

  const wishes = [
    { by: A, title: "一起去看一次日出", done_by: A },
    { by: B, title: "学会做一道对方爱吃的菜", done_by: B },
    { by: A, title: "去海边捡一次贝壳" },
    { by: B, title: "拍一组只属于我们的合照" },
  ];
  for (const w of wishes) {
    const r = await call("/api/wishes", { method: "POST", token: w.by.token, body: { title: w.title } });
    if (w.done_by && r.data?.item) {
      await call(`/api/wishes/${r.data.item.id}`, { method: "PATCH", token: w.done_by.token, body: { done: true } });
    }
  }
  console.log("Wishes: 4 (2 done)");

  await call("/api/diaries", { method: "POST", token: A.token, body: { mood: "😍", text: "今天一起做了晚饭，窗外的晚霞特别好看。" } });
  await call("/api/diaries", { method: "POST", token: B.token, body: { mood: "🥰", text: "谢谢你把最后一只虾留给我。" } });
  console.log("Diaries: 2");

  const cap = await call("/api/capsules", {
    method: "POST",
    token: A.token,
    body: {
      title: "给明年的我们",
      content: "希望明年的今天，我们还像现在这样，一起做饭、看电影、说晚安。",
      unlockAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    },
  });
  if (cap.status !== 200) console.warn("Capsule failed:", JSON.stringify(cap.data));
  console.log("Capsule: 1 (解锁 3 天后)");

  for (const t of [A, B]) await call("/api/love-tree/water", { method: "POST", token: t.token });
  console.log("LoveTree: 2 waterings");

  await call("/api/daily-question", { method: "POST", token: A.token, body: { answer: "去海边看一场日落。" } });
  await call("/api/daily-question", { method: "POST", token: B.token, body: { answer: "去哪都行，和你一起就好。" } });
  console.log("DailyQuestion: 2 answers");

  const drawA = await call("/api/activities/draw", { method: "POST", token: A.token, body: { pile: "home" } });
  if (drawA.data?.draw?.id) await call(`/api/activities/${drawA.data.draw.id}`, { method: "PATCH", token: A.token, body: { favorite: true } });
  await call("/api/activities/draw", { method: "POST", token: B.token, body: { pile: "outdoor" } });
  console.log("ActivityCards: 2 draws, 1 favorite");

  // 聊天消息（WS 交替发送）
  const host = await connectWs(A.token);
  const follower = await connectWs(B.token);
  const say = async (who, text) => {
    who.ws.send(JSON.stringify({ type: "chat:send", text }));
    await sleep(160);
  };
  await say(host, "今天晚饭想吃什么？");
  await say(follower, "一起看部电影吧 🎬 我做番茄牛腩～");
  await say(host, "好，我去洗点水果，再给你留草莓 🍓");
  await say(follower, "那我调投影，今晚一起看《Sintel》");
  host.ws.send(JSON.stringify({ type: "chat:send", kind: "image", attachment: photoUrls[0].url, text: "" }));
  await sleep(200);
  await say(follower, "好看！我设成壁纸了 💜");
  console.log("Chat: 6 messages (1 image)");

  // 一起听：选一首音乐（房主：小明）
  const media = await call("/api/media", { token: A.token });
  const music = (media.data?.items || []).find((m) => m.type === "music");
  if (music) {
    const state = lastRoomState(host.messages);
    const rev = state?.revision ?? 0;
    host.ws.send(
      JSON.stringify({
        type: "room:command",
        commandId: `seed-media-${Date.now()}`,
        expectedRevision: rev,
        action: "media",
        media: {
          id: music.id,
          type: music.type,
          title: music.title,
          artist: music.artist || "",
          durationMs: music.durationMs || 0,
        },
      }),
    );
    await sleep(700);
    const after = lastRoomState(host.messages);
    console.log("Room media:", after?.mediaTitle || "(select failed)", "revision", after?.revision ?? "?");
  } else {
    console.log("Room media: skipped (媒体库无音乐)");
  }

  host.ws.close();
  follower.ws.close();
  await sleep(200);
  console.log("Seed done. 清理用 node scripts/reset-test-data.mjs（需临时开放 55432 端口）");
}

main().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
