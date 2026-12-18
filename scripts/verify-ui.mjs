// SPDX-License-Identifier: AGPL-3.0-only
// Phase 0 POC 浏览器端验收：用无头 Chrome 打开房主与跟随者两个页面，
// 验证播放同步、弹幕广播/渲染、拖动进度同步，并保存截图。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.POC_URL || "http://127.0.0.1:8787";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 用两个独立的浏览器进程分别扮演两台设备：两个页面都处于前台/可见状态，
// 避免同一窗口的后台标签页被浏览器暂停媒体而干扰同步验证。
const launch = () =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--autoplay-policy=no-user-gesture-required",
      "--window-size=1440,900",
    ],
  });
const browserA = await launch();
const browserB = await launch();

function watch(page, label) {
  page.on("pageerror", (err) => console.error(`[${label}] pageerror:`, err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(`[${label}] console.error:`, msg.text());
  });
}

async function snapshot(page) {
  return page.evaluate(() => {
    const video = document.querySelector("#video");
    return {
      currentTime: Number(video.currentTime.toFixed(2)),
      paused: video.paused,
      readyState: video.readyState,
      conn: document.querySelector("#connStatus")?.textContent ?? "",
      role: document.querySelector("#roleStatus")?.textContent ?? "",
      syncDiff: document.querySelector("#syncDiff")?.textContent ?? "",
      clockOffset: document.querySelector("#clockOffset")?.textContent ?? "",
      peers: document.querySelector("#peersMeta")?.textContent ?? "",
      danmakuOnStage: [...document.querySelectorAll("#danmakuLayer .danmaku")].map((el) => el.textContent),
      danmakuHistory: [...document.querySelectorAll("#historyList .history-text")].map((el) => el.textContent),
      playBtn: document.querySelector("#playBtn")?.textContent ?? "",
    };
  });
}

try {
  const room = `ui-${Date.now()}`;
  const host = await browserA.newPage();
  watch(host, "host");
  await host.setViewport({ width: 1440, height: 900 });
  await host.goto(`${BASE}/?name=${encodeURIComponent("小明")}&room=${room}`, {
    waitUntil: "domcontentloaded",
  });
  await host.waitForFunction(() => document.querySelector("#connStatus")?.textContent.includes("已连接"), {
    timeout: 5000,
  });
  await host.waitForFunction(() => document.querySelector("#roleStatus")?.textContent.includes("房主"), {
    timeout: 5000,
  });
  await host.waitForFunction(() => document.querySelector("#video")?.readyState >= 1, { timeout: 8000 });

  const follower = await browserB.newPage();
  watch(follower, "follower");
  await follower.setViewport({ width: 1440, height: 900 });
  await follower.goto(`${BASE}/?name=${encodeURIComponent("小红")}&room=${room}`, {
    waitUntil: "domcontentloaded",
  });
  await follower.waitForFunction(
    () => document.querySelector("#connStatus")?.textContent.includes("已连接"),
    { timeout: 5000 },
  );
  await follower.waitForFunction(
    () => document.querySelector("#roleStatus")?.textContent.includes("跟随者"),
    { timeout: 5000 },
  );
  await follower.waitForFunction(() => document.querySelector("#video")?.readyState >= 1, {
    timeout: 8000,
  });

  // 1. 房主点播放，两端都应开始播放并保持接近
  await host.click("#playBtn");
  await sleep(2500);
  const hostPlay = await snapshot(host);
  const followerPlay = await snapshot(follower);
  assert.equal(hostPlay.paused, false, "房主端应处于播放中");
  assert.equal(followerPlay.paused, false, "跟随端应处于播放中");
  assert.ok(hostPlay.currentTime > 1, `房主端播放时间应前进，实际 ${hostPlay.currentTime}`);
  assert.ok(
    Math.abs(hostPlay.currentTime - followerPlay.currentTime) < 1,
    `两端播放时间应接近：host=${hostPlay.currentTime} follower=${followerPlay.currentTime}`,
  );
  assert.equal(hostPlay.role.includes("房主"), true);
  assert.equal(followerPlay.role.includes("跟随者"), true);
  assert.ok(followerPlay.syncDiff !== "–", "跟随端应显示同步偏差");

  // 2. 房主发弹幕，跟随端弹幕层与历史都应出现
  await host.click('#colorRow .color-dot[data-color="#ffd166"]');
  await host.$eval("#danmakuInput", (el) => {
    el.value = "一起看呀～";
  });
  await host.click("#sendBtn");
  await follower.waitForFunction(
    () =>
      [...document.querySelectorAll("#danmakuLayer .danmaku")].some((el) =>
        el.textContent.includes("一起看呀"),
      ),
    { timeout: 3000 },
  );
  await follower.waitForFunction(
    () => [...document.querySelectorAll("#historyList .history-text")].some((el) => el.textContent.includes("一起看呀")),
    { timeout: 3000 },
  );

  // 3. 跟随端发弹幕，房主端也应收到并显示
  await follower.$eval("#danmakuInput", (el) => {
    el.value = "好呀好呀";
  });
  await follower.click("#sendBtn");
  await host.waitForFunction(
    () =>
      [...document.querySelectorAll("#danmakuLayer .danmaku")].some((el) => el.textContent.includes("好呀好呀")),
    { timeout: 3000 },
  );
  await sleep(600);

  // 4. 截图（两条弹幕此时都在屏幕上）
  await follower.screenshot({ path: path.join(SHOTS, "poc-follower.png") });
  const followerShot = await snapshot(follower);
  await host.screenshot({ path: path.join(SHOTS, "poc-host.png") });
  const hostShot = await snapshot(host);

  // 5. 房主拖动进度到 30 秒，两端应同步跳转
  await host.evaluate(() => {
    const bar = document.querySelector("#seekBar");
    bar.value = "30000";
    bar.dispatchEvent(new Event("input", { bubbles: true }));
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await sleep(1600);
  const hostSeek = await snapshot(host);
  const followerSeek = await snapshot(follower);
  assert.ok(
    hostSeek.currentTime >= 29.5 && hostSeek.currentTime <= 33,
    `房主端应跳到 30 秒附近，实际 ${hostSeek.currentTime}`,
  );
  assert.ok(
    followerSeek.currentTime >= 29.5 && followerSeek.currentTime <= 33,
    `跟随端应跳到 30 秒附近，实际 ${followerSeek.currentTime}`,
  );
  assert.ok(
    Math.abs(hostSeek.currentTime - followerSeek.currentTime) < 1.2,
    `seek 后两端时间应接近：host=${hostSeek.currentTime} follower=${followerSeek.currentTime}`,
  );

  // 6. 跟随者点播放按钮应无效（按钮禁用）
  const followerBtnDisabled = await follower.$eval("#playBtn", (el) => el.disabled);
  assert.equal(followerBtnDisabled, true, "跟随者的播放按钮应禁用");

  const result = {
    room,
    hostPlay,
    followerPlay,
    followerShot,
    hostShot,
    hostSeek,
    followerSeek,
    followerBtnDisabled,
  };
  console.log(JSON.stringify(result, null, 2));
  console.log("\nUI 验收通过，截图已保存到 docs/screenshots/");
} finally {
  await browserA.close();
  await browserB.close();
}
