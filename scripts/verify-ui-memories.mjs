// SPDX-License-Identifier: AGPL-3.0-only
// 开发周期 003 验收：拍照分享相册、聊天拍照、纪念日、一起做的事、情侣日记（两个独立浏览器进程）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "http://192.168.3.6:8088";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const PHOTO1 = process.env.PHOTO1 || "/tmp/couple-photo1.jpg";
const PHOTO2 = process.env.PHOTO2 || "/tmp/couple-photo2.jpg";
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
    if (msg.type() === "error" && !/404|Failed to load resource/.test(msg.text())) {
      console.error(`[${label}] console.error:`, msg.text());
    }
  });
}

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 8000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', "test1234");
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 8000,
  });
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(300);
}

async function clickSection(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(300);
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

  // —— 1. 相册：选照片 → 写说明 → 分享（Web 端 input[type=file] 降级路径）——
  await clickTab(host, "回忆");
  await host.waitForSelector(".memories-page", { timeout: 8000 });
  await host.waitForSelector(".photo-toolbar", { timeout: 8000 });
  const galleryInput = await host.evaluateHandle(() =>
    [...document.querySelectorAll('.memories-page input[type="file"]')].find(
      (el) => !el.hasAttribute("capture"),
    ),
  );
  await galleryInput.asElement().uploadFile(PHOTO1);
  await host.waitForSelector(".pending-photo", { timeout: 6000 });
  await setValue(host, '.pending-form input[type="text"]', "和你一起看的晚霞");
  await host.click(".pending-actions .btn.primary");
  await host.waitForSelector(".photo-card", { timeout: 8000 });
  await sleep(600);
  const hostPhotoCount = await host.evaluate(() => document.querySelectorAll(".photo-card").length);
  console.log("相册照片数:", hostPhotoCount);

  // 跟随端切到回忆，应能看到新照片
  await clickTab(follower, "回忆");
  await follower.waitForSelector(".photo-card", { timeout: 8000 });
  const followerPhotoCount = await follower.evaluate(
    () => document.querySelectorAll(".photo-card").length,
  );
  console.log("跟随端相册照片数:", followerPhotoCount);
  if (hostPhotoCount < 1 || followerPhotoCount < 1) throw new Error("照片未同步到双方相册");

  await host.screenshot({ path: path.join(SHOTS, "full-photos.png") });
  await host.click(".photo-card");
  await host.waitForSelector(".lightbox-inner img", { timeout: 5000 });
  await sleep(500);
  await host.screenshot({ path: path.join(SHOTS, "full-photo-lightbox.png") });
  await host.click(".lightbox-actions .btn.ghost");
  await host.waitForFunction(() => !document.querySelector(".lightbox"), { timeout: 4000 });

  // —— 2. 聊天拍照：聊天输入栏的 capture 文件输入（手机上会调起相机）——
  await clickTab(host, "聊天");
  await host.waitForSelector(".chat-input-bar", { timeout: 5000 });
  const chatCamera = await host.$('.chat-input-bar input[type="file"][capture]');
  if (!chatCamera) throw new Error("未找到聊天拍照入口");
  await chatCamera.uploadFile(PHOTO2);
  await host.waitForSelector(".chat-bubble.image .chat-image", { timeout: 8000 });
  await clickTab(follower, "聊天");
  await follower.waitForSelector(".chat-bubble.image .chat-image", { timeout: 8000 });
  await sleep(500);
  await follower.screenshot({ path: path.join(SHOTS, "full-chat-photo.png") });
  console.log("聊天拍照发送成功（双方可见）");

  // —— 3. 纪念日：在一起的第一天 + 自定义纪念日 ——
  await clickTab(host, "回忆");
  await clickSection(host, "纪念日");
  await host.waitForSelector('.inline-form input[type="date"]', { timeout: 5000 });
  await setValue(host, '.inline-form input[type="date"]', "2024-05-20");
  await host.click(".inline-form .btn.primary");
  await host.waitForSelector(".together-number", { timeout: 8000 });
  const togetherText = await host.evaluate(
    () => document.querySelector(".together-label")?.textContent || "",
  );
  console.log("在一起天数:", togetherText);
  if (!togetherText.includes("第") || !togetherText.includes("天")) {
    throw new Error("在一起天数未显示");
  }

  await setValue(host, '.date-form input[type="text"]', "第一次约会");
  await setValue(host, '.date-form input[type="date"]', "2024-06-01");
  await host.click(".date-form .btn.primary");
  await host.waitForSelector(".date-item", { timeout: 6000 });
  const dateItemText = await host.evaluate(
    () => document.querySelector(".date-item")?.textContent || "",
  );
  console.log("纪念日列表:", dateItemText.replace(/\s+/g, " ").trim());
  if (!dateItemText.includes("第一次约会")) throw new Error("纪念日未添加");
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-dates.png") });

  // —— 4. 一起做的事 ——
  await clickSection(host, "一起做的事");
  await host.waitForSelector(".wish-form", { timeout: 5000 });
  await setValue(host, '.wish-form input[type="text"]', "一起去看一次日出");
  await host.click(".wish-form .btn.primary");
  await host.waitForSelector(".wish-item", { timeout: 6000 });
  await host.click('.wish-item input[type="checkbox"]');
  await waitText(host, "已完成 1 / 1", 6000);
  console.log("愿望清单: 添加并完成 1 件");
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-wishes.png") });

  // 跟随端验证愿望同步
  await clickTab(follower, "回忆");
  await clickSection(follower, "一起做的事");
  await follower.waitForSelector(".wish-item", { timeout: 6000 });
  await waitText(follower, "已完成 1 / 1", 6000);
  console.log("跟随端看到愿望清单已完成 1 / 1");

  // —— 5. 情侣日记 ——
  await clickSection(host, "日记");
  await host.waitForSelector(".diary-form", { timeout: 5000 });
  await host.evaluate(() => {
    [...document.querySelectorAll(".mood-btn")].find((el) => el.textContent === "😍")?.click();
  });
  await setValue(host, ".diary-form textarea", "今天一起看了电影，很开心。");
  await host.click(".diary-form .btn.primary");
  await host.waitForSelector(".diary-card", { timeout: 6000 });
  const diaryText = await host.evaluate(
    () => document.querySelector(".diary-text")?.textContent || "",
  );
  console.log("日记内容:", diaryText);
  if (!diaryText.includes("今天一起看了电影")) throw new Error("日记未保存");
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-diary.png") });

  await clickSection(follower, "日记");
  await follower.waitForSelector(".diary-card", { timeout: 6000 });
  console.log("跟随端看到日记");

  console.log("\n回忆功能 UI 验收通过");
} finally {
  await browserA.close();
  await browserB.close();
}
