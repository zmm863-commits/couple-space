// SPDX-License-Identifier: AGPL-3.0-only
// 正式版前端端到端验收：两个独立浏览器进程分别登录两位成员，验证一起看、弹幕、聊天、五子棋、下载页。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "http://127.0.0.1:3100";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function watch(page, label) {
  page.on("pageerror", (err) => console.error(`[${label}] pageerror:`, err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(`[${label}] console.error:`, msg.text());
  });
}

async function login(page, name, password) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 8000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', password);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 8000,
  });
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    const tab = [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text));
    tab?.click();
  }, label);
  await sleep(300);
}

async function videoInfo(page) {
  return page.evaluate(() => {
    const v = document.querySelector("video, audio");
    return v
      ? {
          currentTime: Number(v.currentTime.toFixed(2)),
          paused: v.paused,
          readyState: v.readyState,
          muted: v.muted,
        }
      : null;
  });
}

const browserA = await launch();
const browserB = await launch();

try {
  const host = await browserA.newPage();
  watch(host, "host");
  await host.setViewport({ width: 1440, height: 900 });

  // 登录页截图（先不登录）
  await host.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await host.waitForSelector(".login-card", { timeout: 8000 });
  await host.screenshot({ path: path.join(SHOTS, "full-login.png") });

  // 房主登录
  await login(host, "小明", "test1234");
  await host.waitForFunction(() => document.querySelectorAll(".media-item").length > 0, {
    timeout: 10000,
  });
  await host.screenshot({ path: path.join(SHOTS, "full-home.png") });

  // 选择 demo 并播放
  await host.click(".media-item");
  await host.waitForSelector(".stage video", { timeout: 8000 });
  await sleep(600);
  await host.click(".controls .btn.primary");
  await sleep(2500);

  // 跟随者登录
  const follower = await browserB.newPage();
  watch(follower, "follower");
  await follower.setViewport({ width: 1440, height: 900 });
  await login(follower, "小红", "test1234");
  await follower.waitForSelector(".stage video", { timeout: 8000 });
  await sleep(2500);

  const hostInfo = await videoInfo(host);
  const followerInfo = await videoInfo(follower);
  console.log("播放状态:", { hostInfo, followerInfo });
  if (!hostInfo || !followerInfo) throw new Error("未找到播放器元素");
  if (hostInfo.paused) throw new Error("房主端未在播放");
  if (followerInfo.paused) throw new Error("跟随端未在播放");
  if (Math.abs(hostInfo.currentTime - followerInfo.currentTime) > 1.2) {
    throw new Error(`两端播放时间差距过大: ${hostInfo.currentTime} vs ${followerInfo.currentTime}`);
  }

  // 房主发弹幕
  await host.type(".danmaku-form input[type='text']", "一起看呀～");
  await host.click(".danmaku-form .btn.primary");
  await follower.waitForFunction(
    () =>
      [...document.querySelectorAll(".danmaku-layer .danmaku")].some((el) =>
        el.textContent.includes("一起看呀"),
      ),
    { timeout: 4000 },
  );
  // 跟随者发弹幕
  await follower.type(".danmaku-form input[type='text']", "好呀好呀");
  await follower.click(".danmaku-form .btn.primary");
  await host.waitForFunction(
    () =>
      [...document.querySelectorAll(".danmaku-layer .danmaku")].some((el) =>
        el.textContent.includes("好呀好呀"),
      ),
    { timeout: 4000 },
  );
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-cinema.png") });
  await follower.screenshot({ path: path.join(SHOTS, "full-follower.png") });

  // 聊天
  await clickTab(host, "聊天");
  await clickTab(follower, "聊天");
  await host.type(".chat-input-bar textarea", "今晚看什么？");
  await host.click(".chat-input-bar .btn.primary");
  await follower.waitForFunction(
    () => [...document.querySelectorAll(".chat-text")].some((el) => el.textContent.includes("今晚看什么")),
    { timeout: 4000 },
  );
  await follower.type(".chat-input-bar textarea", "就看这部 demo 呀");
  await follower.click(".chat-input-bar .btn.primary");
  await host.waitForFunction(
    () => [...document.querySelectorAll(".chat-text")].some((el) => el.textContent.includes("就看这部")),
    { timeout: 4000 },
  );
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-chat.png") });

  // 五子棋
  await clickTab(host, "游戏");
  await clickTab(follower, "游戏");
  await host.waitForSelector(".game-card .btn", { timeout: 8000 });
  await follower.waitForSelector(".game-card .btn", { timeout: 8000 });
  await host.evaluate(() => {
    [...document.querySelectorAll(".game-card .btn")].find((b) => b.textContent.includes("开始对局"))?.click();
  });
  await host.waitForSelector(".gomoku-board", { timeout: 4000 });
  await follower.waitForSelector(".gomoku-board", { timeout: 4000 });
  // 房主（黑）落子中心
  await host.evaluate(() => {
    const cells = [...document.querySelectorAll(".gomoku-cell")];
    cells[7 * 15 + 7]?.click();
  });
  await follower.waitForFunction(
    () => document.querySelectorAll(".gomoku-cell.black").length === 1,
    { timeout: 4000 },
  );
  await sleep(300);
  await host.screenshot({ path: path.join(SHOTS, "full-games.png") });

  // 下载页
  await clickTab(host, "下载");
  await host.waitForSelector(".downloads-page", { timeout: 4000 });
  await sleep(800);
  await host.screenshot({ path: path.join(SHOTS, "full-downloads.png") });

  // 清理游戏状态
  await clickTab(follower, "游戏");
  await follower.evaluate(() => {
    [...document.querySelectorAll(".btn")].find((b) => b.textContent.includes("返回游戏列表"))?.click();
  });
  await sleep(300);

  console.log("\nUI 端到端验收通过，截图已保存到 docs/screenshots/");
  console.log(JSON.stringify({ hostInfo, followerInfo }, null, 2));
} finally {
  await browserA.close();
  await browserB.close();
}
