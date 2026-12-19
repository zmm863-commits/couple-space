// SPDX-License-Identifier: AGPL-3.0-only
// 开发周期 005 验收：登录页扫码/邀请码链接 + 视频通话省流模式
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "https://couple.ppcat.online";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const PASSWORD = process.env.TEST_PASSWORD || "test1234";
const ENV_INVITE = (() => {
  try {
    const line = fs
      .readFileSync(path.join(ROOT, ".env"), "utf8")
      .split("\n")
      .find((l) => l.trim().startsWith("INVITE_CODE="));
    return line ? line.slice(line.indexOf("=") + 1).trim() : "";
  } catch {
    return "";
  }
})();
const INVITE = process.env.TEST_INVITE || ENV_INVITE || "TESTCODE";
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const launch = () =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    protocolTimeout: 60000,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--window-size=1440,900",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });

function watch(page, label) {
  page.on("pageerror", (err) => console.error(`[${label}] pageerror:`, err.message));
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
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    value,
  );
}

const browserQR = await launch();
let browserA;
let browserB;
try {
  // —— 1. 登录页：扫码打开 + 邀请码链接（独立浏览器，避免与登录后的 localStorage 互相影响） ——
  const page = await browserQR.newPage();
  watch(page, "login");
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 10000 });
  await page.waitForSelector(".login-qr img", { timeout: 8000 });
  const before = await page.evaluate(() => ({
    qrPrefix: document.querySelector(".login-qr img")?.src.slice(0, 22),
    url: document.querySelector(".login-qr-url")?.textContent || "",
    hasInviteHint: document.body.textContent.includes("二维码已包含邀请码"),
  }));
  console.log("登录页二维码:", JSON.stringify(before));
  if (!before.qrPrefix.startsWith("data:image/png") || before.url.includes("invite=")) {
    throw new Error("登录页二维码生成异常");
  }
  await page.screenshot({ path: path.join(SHOTS, "full-login-qr.png") });

  // 切到注册模式并填邀请码：二维码应带 ?invite=
  await clickByText(page, ".login-switch button", "创建账号");
  const qrSrcBefore = await page.evaluate(() => document.querySelector(".login-qr img")?.src || "");
  await setValue(page, '.login-form input[autocapitalize="characters"]', INVITE);
  await page.waitForFunction(
    (code) => document.querySelector(".login-qr-url")?.textContent.includes(`invite=${code}`),
    { timeout: 6000 },
    INVITE,
  );
  const after = await page.evaluate(() => ({
    url: document.querySelector(".login-qr-url")?.textContent || "",
    hasInviteHint: document.body.textContent.includes("二维码已包含邀请码"),
    qrChanged: (document.querySelector(".login-qr img")?.src || "") !== "",
  }));
  console.log("注册模式二维码:", JSON.stringify(after));
  if (!after.hasInviteHint || !after.url.includes(`invite=${INVITE}`)) {
    throw new Error("注册模式二维码未包含邀请码");
  }
  await page.screenshot({ path: path.join(SHOTS, "full-login-qr-invite.png") });
  void qrSrcBefore;

  // 带 ?invite= 打开：创建账号模式下邀请码应已预填
  const invitePage = await browserQR.newPage();
  await invitePage.setViewport({ width: 1440, height: 900 });
  await invitePage.goto(`${BASE}/?invite=${INVITE}`, { waitUntil: "domcontentloaded" });
  await invitePage.waitForSelector(".login-card", { timeout: 10000 });
  await clickByText(invitePage, ".login-switch button", "创建账号");
  await sleep(300);
  const prefilled = await invitePage.$eval(
    '.login-form input[autocapitalize="characters"]',
    (el) => el.value,
  );
  console.log("邀请码链接预填:", prefilled);
  if (prefilled !== INVITE) throw new Error("邀请码链接未预填");
  await invitePage.close();
  await browserQR.close();

  // —— 2. 视频通话省流模式（两个独立浏览器进程，分别登录小明/小红） ——
  browserA = await launch();
  browserB = await launch();
  const host = await browserA.newPage();
  const follower = await browserB.newPage();
  watch(host, "host");
  watch(follower, "follower");
  await host.setViewport({ width: 1440, height: 900 });
  await follower.setViewport({ width: 1440, height: 900 });
  await login(host, "小明");
  await login(follower, "小红");

  await host.click('button[aria-label="通话"]');
  await host.waitForSelector(".call-panel", { timeout: 6000 });
  await clickByText(host, ".call-panel-actions .btn", "视频通话");
  await host.waitForFunction(() => document.querySelector(".call-overlay")?.dataset.phase === "calling", {
    timeout: 8000,
  });
  await follower.waitForFunction(() => document.querySelector(".call-overlay")?.dataset.phase === "incoming", {
    timeout: 10000,
  });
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
  const saverBtnText = await host.evaluate(
    () => [...document.querySelectorAll(".call-actions .btn")].find((b) => b.textContent.includes("省流"))?.textContent || "",
  );
  if (!saverBtnText.includes("省流模式")) throw new Error("未找到省流模式按钮");
  await clickByText(host, ".call-actions .btn", "省流模式");
  await host.waitForFunction(
    () => document.querySelector(".call-overlay")?.dataset.saver === "1",
    { timeout: 6000 },
  );
  const afterSaver = await host.evaluate(() => ({
    saver: document.querySelector(".call-overlay")?.dataset.saver,
    btn: [...document.querySelectorAll(".call-actions .btn")].find((b) => b.textContent.includes("省流"))?.textContent || "",
    pc: document.querySelector(".call-overlay")?.dataset.pc,
  }));
  console.log("省流模式开启:", JSON.stringify(afterSaver));
  if (afterSaver.saver !== "1" || !afterSaver.btn.includes("切高清")) {
    throw new Error("省流模式状态异常");
  }
  await sleep(500);
  await host.screenshot({ path: path.join(SHOTS, "full-call-saver.png") });
  await clickByText(host, ".call-actions .btn", "切高清");
  await host.waitForFunction(() => document.querySelector(".call-overlay")?.dataset.saver === "0", {
    timeout: 6000,
  });
  console.log("省流模式已切回高清");
  await clickByText(host, ".call-actions .btn", "挂断");
  await host.waitForFunction(() => !document.querySelector(".call-overlay"), { timeout: 8000 });
  await follower.waitForFunction(() => !document.querySelector(".call-overlay"), { timeout: 8000 });

  console.log("\nPhase 4 复用功能 UI 验收通过（扫码打开/邀请码二维码 + 通话省流模式）");
} finally {
  await browserQR.close().catch(() => {});
  if (browserA) await browserA.close().catch(() => {});
  if (browserB) await browserB.close().catch(() => {});
}
