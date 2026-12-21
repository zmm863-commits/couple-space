// SPDX-License-Identifier: AGPL-3.0-only
// 开发周期 004 验收：通过 HTTPS 入口验证实时相机、相册增强、时光轴、时间胶囊、爱情树、抽活动卡、每日一问、视频通话
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "https://couple.ppcat.online";
const CF_IP = process.env.CF_IP || "104.21.1.224";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const VIDEO_FILE = process.env.VIDEO_FILE || "/tmp/couple-video.mp4";
const PASSWORD = process.env.TEST_PASSWORD || "test1234";
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const launch = () =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--window-size=1440,900",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      `--host-resolver-rules=MAP couple.ppcat.online ${CF_IP}`,
    ],
  });

function watch(page, label) {
  page.on("pageerror", (err) => console.error(`[${label}] pageerror:`, err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/404|Failed to load resource|favicon/.test(msg.text())) {
      console.error(`[${label}] console.error:`, msg.text());
    }
  });
}

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 10000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 12000,
  });
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(300);
}

async function clickSection(page, label) {
  // 回忆 tab 是按需加载的：等分段导航出现后再点（周期 019 起）
  await page.waitForSelector(".section-tab", { timeout: 8000 });
  await page.evaluate((text) => {
    [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(350);
}

async function clickByText(page, selector, text) {
  await page.evaluate(
    (sel, t) => {
      [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(t))?.click();
    },
    selector,
    text,
  );
  await sleep(250);
}

async function setValue(page, selector, value) {
  await page.$eval(
    selector,
    (el, v) => {
      const proto =
        el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    value,
  );
}

async function waitText(page, text, timeout = 8000) {
  await page.waitForFunction((t) => document.body.textContent.includes(t), { timeout }, text);
}

const browserA = await launch();
const browserB = await launch();
try {
  const host = await browserA.newPage();
  const follower = await browserB.newPage();
  watch(host, "host");
  watch(follower, "follower");
  await host.setViewport({ width: 1440, height: 900 });
  await follower.setViewport({ width: 1440, height: 900 });
  await login(host, "小明");
  await login(follower, "小红");

  const env = await host.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration("/");
    return {
      secure: window.isSecureContext,
      hasServiceWorker: Boolean(reg),
      hasPushManager: "PushManager" in window,
      hasMediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    };
  });
  console.log("安全上下文检查:", JSON.stringify(env));
  if (!env.secure || !env.hasMediaDevices) throw new Error("HTTPS 安全上下文不可用");

  // —— 1. 应用内实时相机 ——
  await clickTab(host, "回忆");
  await host.waitForSelector(".photo-toolbar", { timeout: 8000 });
  await clickByText(host, ".photo-toolbar-actions .btn", "拍照");
  await host.waitForSelector(".camera-modal", { timeout: 8000 });
  await host.waitForFunction(
    () => {
      const v = document.querySelector(".camera-video");
      return v && v.readyState >= 2 && v.videoWidth > 0;
    },
    { timeout: 12000 },
  );
  await sleep(600);
  await host.screenshot({ path: path.join(SHOTS, "full-camera.png") });
  console.log("应用内相机已打开（getUserMedia）");
  await host.click(".camera-shutter");
  await host.waitForSelector(".pending-photo", { timeout: 8000 });
  await waitText(host, "待分享照片").catch(() => {});
  await setValue(host, '.pending-form input[type="text"]', "用应用内相机拍的");
  await host.click(".pending-actions .btn.primary");
  await host.waitForSelector(".photo-card", { timeout: 10000 });
  await sleep(800);
  const photoCount = await host.evaluate(() => document.querySelectorAll(".photo-card").length);
  console.log("应用内相机拍照并发布，相册照片数:", photoCount);
  if (photoCount < 1) throw new Error("相机照片未出现在相册");

  // —— 2. 相册视频 + 收藏 + 灯箱幻灯片 ——
  const galleryInput = await host.evaluateHandle(() =>
    [...document.querySelectorAll('.memories-page input[type="file"]')].find(
      (el) => !el.hasAttribute("capture"),
    ),
  );
  await galleryInput.asElement().uploadFile(VIDEO_FILE);
  await host.waitForSelector(".pending-photo video", { timeout: 8000 });
  await setValue(host, '.pending-form input[type="text"]', "测试小视频");
  await host.click(".pending-actions .btn.primary");
  await host.waitForSelector(".photo-video", { timeout: 12000 });
  console.log("视频上传并显示在相册");

  await host.click(".photo-card .photo-star");
  await host.waitForFunction(() => Boolean(document.querySelector(".photo-star.active")), {
    timeout: 6000,
  });
  await clickByText(host, ".photo-filter .btn", "收藏");
  await host.waitForSelector(".photo-card", { timeout: 5000 });
  await clickByText(host, ".photo-filter .btn", "全部");
  await sleep(300);

  await host.click(".photo-card");
  await host.waitForSelector(".lightbox-nav", { timeout: 5000 });
  await clickByText(host, ".lightbox-nav .btn", "播放幻灯片");
  await clickByText(host, ".lightbox-nav .btn", "停止幻灯片");
  await clickByText(host, ".lightbox-actions .btn", "关闭");
  await host.waitForFunction(() => !document.querySelector(".lightbox"), { timeout: 5000 });
  console.log("相册收藏过滤、灯箱与幻灯片可用");

  // —— 3. 时光轴 ——
  await clickSection(host, "时光轴");
  await host.waitForSelector(".timeline-item", { timeout: 8000 });
  await host.waitForSelector(".timeline-thumb", { timeout: 5000 });
  const timelineCount = await host.evaluate(() => document.querySelectorAll(".timeline-item").length);
  console.log("时光轴事件数:", timelineCount);
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-timeline.png") });

  // —— 4. 时间胶囊（对方解锁前看不到内容）——
  await clickSection(host, "时间胶囊");
  await host.waitForSelector(".capsule-form", { timeout: 5000 });
  await setValue(host, ".capsule-form input[type='text']", "给明年的我们");
  await setValue(host, ".capsule-form textarea", "希望明年的今天，我们还记得今天拍的照片。");
  const unlockValue = await host.evaluate(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
      d.getMinutes(),
    )}`;
  });
  await setValue(host, ".capsule-form input[type='datetime-local']", unlockValue);
  await clickByText(host, ".capsule-actions .btn", "封存时间胶囊");
  await host.waitForSelector(".capsule-card", { timeout: 8000 });
  await host.waitForFunction(
    () => Boolean(document.querySelector(".capsule-content")) && Boolean(document.querySelector(".capsule-card.sealed")),
    { timeout: 6000 },
  );
  await sleep(300);
  await host.screenshot({ path: path.join(SHOTS, "full-capsules.png") });
  console.log("小明封存时间胶囊（自己可见内容）");

  await clickTab(follower, "回忆");
  await clickSection(follower, "时间胶囊");
  await follower.waitForSelector(".capsule-card", { timeout: 8000 });
  const followerView = await follower.evaluate(() => ({
    locked: Boolean(document.querySelector(".capsule-locked")),
    hasContent: Boolean(document.querySelector(".capsule-content")),
    title: document.querySelector(".capsule-title")?.textContent || "",
  }));
  console.log("小红看到的胶囊:", JSON.stringify(followerView));
  if (!followerView.locked || followerView.hasContent) {
    throw new Error("时间胶囊未对对方保密");
  }
  await sleep(300);
  await follower.screenshot({ path: path.join(SHOTS, "full-capsule-locked.png") });

  // —— 5. 爱情树：双方各浇一次水 ——
  await clickSection(host, "爱情树");
  await host.waitForSelector(".tree-emoji", { timeout: 8000 });
  await clickByText(host, ".tree-actions .btn", "浇水");
  await host.waitForFunction(
    () => {
      const btn = document.querySelector(".tree-actions .btn");
      return btn?.disabled && btn.textContent.includes("今天已浇水");
    },
    { timeout: 10000 },
  );
  await waitText(host, "成长值 8", 8000);
  const disabledAfterWater = await host.evaluate(
    () => document.querySelector(".tree-actions .btn")?.disabled,
  );
  if (!disabledAfterWater) throw new Error("浇水后按钮应禁用");
  await clickSection(follower, "爱情树");
  await follower.waitForSelector(".tree-emoji", { timeout: 8000 });
  await clickByText(follower, ".tree-actions .btn", "浇水");
  await waitText(host, "成长值 16", 8000);
  await waitText(host, "小明、小红 浇过水", 8000);
  console.log("爱情树：双方各浇一次，成长值 16");
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-tree.png") });

  // —— 6. 抽活动卡 ——
  await clickTab(host, "游戏");
  await host.waitForFunction(() => document.querySelectorAll(".game-card").length >= 4, {
    timeout: 8000,
  });
  await clickByText(host, ".game-card .btn.primary", "去抽一张");
  await host.waitForSelector(".activity-pile", { timeout: 8000 });
  await host.click(".activity-pile.home");
  await host.waitForSelector(".activity-result h3", { timeout: 8000 });
  const drawnTitle = await host.evaluate(() => document.querySelector(".activity-result h3").textContent);
  await clickByText(host, ".activity-result .btn", "收藏");
  await host.waitForFunction(
    () => document.body.textContent.includes("已收藏") || Boolean(document.querySelector(".activity-history")),
    { timeout: 6000 },
  );
  await sleep(300);
  await host.screenshot({ path: path.join(SHOTS, "full-activity.png") });
  console.log("抽活动卡:", drawnTitle);

  // —— 7. 每日一问 ——
  await clickByText(host, ".game-actions .btn", "返回游戏列表");
  await host.waitForSelector(".game-card", { timeout: 6000 });
  await clickByText(host, ".game-card .btn.primary", "回答今天的问题");
  await host.waitForSelector(".daily-card", { timeout: 8000 });
  await setValue(host, ".daily-answer-form textarea", "今天完成了新功能，很开心。");
  await host.click(".daily-actions .btn.primary");
  await host.waitForSelector(".daily-answer-block.mine", { timeout: 8000 });
  await waitText(host, "等 TA 写下答案", 8000);

  await clickTab(follower, "游戏");
  await follower.waitForSelector(".game-card .btn.primary", { timeout: 8000 });
  await clickByText(follower, ".game-card .btn.primary", "回答今天的问题");
  await follower.waitForSelector(".daily-card", { timeout: 8000 });
  await setValue(follower, ".daily-answer-form textarea", "我也很开心！");
  await follower.click(".daily-actions .btn.primary");
  await follower.waitForSelector(".daily-answer-block.mine", { timeout: 8000 });
  await waitText(host, "我也很开心！", 8000);
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-daily.png") });
  console.log("每日一问：双方回答后互相可见");

  // —— 8. 视频通话（WebRTC，HTTPS + 假摄像头/麦克风）——
  await host.click('button[aria-label="通话"]');
  await host.waitForSelector(".call-panel", { timeout: 6000 });
  await clickByText(host, ".call-panel-actions .btn", "视频通话");
  await host.waitForFunction(
    () => document.querySelector(".call-overlay")?.dataset.phase === "calling",
    { timeout: 8000 },
  );
  await follower.waitForFunction(
    () => document.querySelector(".call-overlay")?.dataset.phase === "incoming",
    { timeout: 10000 },
  );
  await sleep(400);
  await follower.screenshot({ path: path.join(SHOTS, "full-call-incoming.png") });
  await follower.click(".call-actions .btn.primary");
  await host.waitForFunction(
    () => {
      const el = document.querySelector(".call-overlay");
      return el && el.dataset.phase === "active" && el.dataset.pc === "connected";
    },
    { timeout: 25000 },
  );
  await follower.waitForFunction(
    () => {
      const el = document.querySelector(".call-overlay");
      return el && el.dataset.phase === "active" && el.dataset.pc === "connected";
    },
    { timeout: 25000 },
  );
  await sleep(800);
  await host.screenshot({ path: path.join(SHOTS, "full-call.png") });
  console.log("视频通话已接通（WebRTC connected）");
  await clickByText(host, ".call-actions .btn", "挂断");
  await host.waitForFunction(() => !document.querySelector(".call-overlay"), { timeout: 8000 });
  await follower.waitForFunction(() => !document.querySelector(".call-overlay"), { timeout: 8000 });

  console.log("\nPhase 3 UI 验收通过（相机、相册增强、时光轴、时间胶囊、爱情树、活动卡、每日一问、视频通话）");
} finally {
  await browserA.close();
  await browserB.close();
}
