// SPDX-License-Identifier: AGPL-3.0-only
// 观影缓冲协同验收：房主页面 + 观众 WS；观众上报 buffer=true 时房主自动暂停并显示等待，buffer=false 后自动继续
// 前置：线上/本地 API 可达 + 演示数据（scripts/seed-demo.mjs）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import WebSocket from "ws";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const WS_BASE = BASE.replace(/^http/, "ws") + "/ws";
const SHOT = path.join(ROOT, "docs", "screenshots", "buffer-sync.png");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const fail = (msg) => {
  results.push("FAIL " + msg);
  console.log("FAIL", msg);
};
const pass = (msg) => {
  results.push("PASS " + msg);
  console.log("PASS", msg);
};

async function loginApi(name) {
  const r = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, password: process.env.TEST_PASSWORD || "test1234" }),
  });
  const d = await r.json();
  if (!r.ok || !d.token) throw new Error("login " + name + " failed: " + JSON.stringify(d).slice(0, 120));
  return d;
}

async function main() {
  const follower = await loginApi("小红");
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--autoplay-policy=no-user-gesture-required"],
  });
  let ws;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".login-card", { timeout: 12000 });
    await page.type('.login-form input[type="text"]', "小明");
    await page.type('.login-form input[type="password"]', "test1234");
    await page.click('.login-form button[type="submit"]');
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 });
    await sleep(600);

    // 观众 WS
    ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(follower.token)}`);
    const inbox = [];
    ws.on("message", (raw) => {
      try {
        inbox.push(JSON.parse(raw.toString()));
      } catch {
        /* ignore */
      }
    });
    await new Promise((res, rej) => {
      ws.once("open", res);
      ws.once("error", rej);
    });
    await sleep(900);

    // 房主选片：Sintel（无则 demo）
    let picked = "";
    for (const name of ["Sintel", "demo"]) {
      const ok = await page.evaluate((n) => {
        const el = [...document.querySelectorAll(".media-item")].find((x) => x.textContent.includes(n));
        if (!el) return false;
        el.click();
        return true;
      }, name);
      if (ok) {
        picked = name;
        break;
      }
    }
    if (!picked) throw new Error("未找到可选的电影");
    await page.waitForSelector("video", { timeout: 8000 });
    await sleep(1200);
    const vready = await page
      .waitForFunction(
        () => {
          const v = document.querySelector("video");
          return v && v.readyState >= 2;
        },
        { timeout: 15000 },
      )
      .then(() => true)
      .catch(() => false);
    pass(`选片 ${picked}；video ready=${vready}`);

    // 播放
    await page.evaluate(() => document.querySelector(".controls .btn.primary")?.click());
    const playing = (arr) => {
      for (let i = arr.length - 1; i >= 0; i -= 1) {
        if (arr[i].type === "room:state") return Boolean(arr[i].playing);
      }
      return null;
    };
    let started = false;
    for (let i = 0; i < 30; i += 1) {
      if (playing(inbox) === true) {
        started = true;
        break;
      }
      await sleep(200);
    }
    if (started) pass("房主播放后房间 room:state.playing=true");
    else fail("房间未进入播放状态（收不到 playing=true）");

    // 观众上报缓冲
    const before = inbox.length;
    ws.send(JSON.stringify({ type: "player:buffer", buffering: true }));
    let paused = false;
    for (let i = 0; i < 40; i += 1) {
      await sleep(150);
      if (inbox.slice(before).some((m) => m.type === "room:state" && m.playing === false)) {
        paused = true;
        break;
      }
    }
    if (paused) pass("收到观众 player:buffer(true) 后房主自动发送 pause（room:state.playing=false）");
    else fail("缓冲上报后房间未自动暂停");

    // 房主页面等待提示
    const flag = await page
      .waitForFunction(() => {
        const el = document.querySelector(".buffer-flag");
        return el && /缓冲/.test(el.textContent);
      }, { timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    if (flag) pass("房主页面显示 buffer-flag 等待提示：" + (await page.evaluate(() => document.querySelector(".buffer-flag")?.textContent?.trim() || "")));
    else fail("房主页面未显示 buffer-flag");
    await page.screenshot({ path: SHOT });

    // 缓冲结束 → 自动恢复
    const beforeResume = inbox.length;
    ws.send(JSON.stringify({ type: "player:buffer", buffering: false }));
    let resumed = false;
    for (let i = 0; i < 40; i += 1) {
      await sleep(150);
      if (inbox.slice(beforeResume).some((m) => m.type === "room:state" && m.playing === true)) {
        resumed = true;
        break;
      }
    }
    if (resumed) pass("缓冲上报 false 后房主自动恢复播放（room:state.playing=true）");
    else fail("缓冲结束后房间未自动恢复播放");
    const flagGone = await page
      .waitForFunction(() => !document.querySelector(".buffer-flag"), { timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    if (flagGone) pass("buffer-flag 已消失");
    else fail("buffer-flag 未消失");
  } finally {
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    await browser.close();
  }
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n缓冲协同验收失败 ${failed} 项` : "\n缓冲协同验收通过（自动暂停等待/恢复/提示均正常）");
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error("缓冲协同验收异常:", e.message);
  process.exitCode = 1;
});
