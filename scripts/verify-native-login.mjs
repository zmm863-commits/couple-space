// SPDX-License-Identifier: AGPL-3.0-only
// 原生壳登录页校验（周期 018，headless 模拟 Capacitor WebView；真机离线时的替代验证）：
// 以 http://localhost/ 提供 APK 内嵌的 server/public 前端，并注入 window.Capacitor.isNativePlatform()=true：
//  1) 登录页显示「服务器地址」，默认 https://couple.ppcat.online，并显示 AGPL 源代码/许可证链接；
//  2) 非法地址（ftp://）被拦截并提示；改成局域网 http://192.168.3.6:8088 会写入 localStorage.couple_api_base；
//  3) 改回 HTTPS 地址后可正常登录进入主界面，pageerror 0。
// 前置：seed-demo（小明/小红 test1234）；BASE_API 默认 https://couple.ppcat.online（状态接口/登录请求真实发往它）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(ROOT, "server", "public");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const API = (process.env.BASE_API || "https://couple.ppcat.online").replace(/\/$/, "");
const PASSWORD = process.env.TEST_PASSWORD || "test1234";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { api: API };
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
try {
  const page = await browser.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on("request", async (req) => {
    const url = req.url();
    if (url.startsWith("http://localhost/")) {
      const u = new URL(url);
      let rel = decodeURIComponent(u.pathname);
      if (rel === "/") rel = "/index.html";
      const file = path.join(PUB, rel);
      if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        await req.respond({ status: 404, contentType: "text/plain", body: "not found" });
        return;
      }
      const ext = path.extname(file).toLowerCase();
      await req.respond({ status: 200, contentType: MIME[ext] || "application/octet-stream", body: fs.readFileSync(file) });
      return;
    }
    await req.continue();
  });
  await page.evaluateOnNewDocument(() => {
    // @capacitor/core 以 window.androidBridge 是否存在判定 Android 原生壳
    window.androidBridge = {};
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" };
  });
  await page.goto("http://localhost/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 20000 });
  await sleep(1200);

  const initial = await page.evaluate(() => ({
    serverField: Boolean(document.querySelector(".login-server input")),
    serverBase: document.querySelector(".login-server input")?.value || "",
    legalLinks: [...document.querySelectorAll(".login-legal a")].map((a) => a.getAttribute("href")),
    qrVisible: Boolean(document.querySelector(".login-qr")),
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    stored: localStorage.getItem("couple_api_base") || "",
  }));
  report.initial = initial;
  if (!initial.serverField) failures.push("原生壳登录页缺少「服务器地址」输入框");
  if (initial.serverBase !== API) failures.push(`默认服务器地址异常：${initial.serverBase}（应 ${API}）`);
  if (!initial.legalLinks.some((h) => String(h || "").includes("github.com/zmm863-commits/couple-space"))) failures.push("原生壳登录页缺少 AGPL 源代码链接");
  if (!initial.legalLinks.some((h) => String(h || "").endsWith("/LICENSE"))) failures.push("原生壳登录页缺少许可证链接");
  if (initial.qrVisible) failures.push("原生壳登录页不应显示扫码卡片");
  if (initial.overflowX) failures.push("原生壳登录页横向溢出");
  await page.screenshot({ path: path.join(SHOTS, "native-login-server.png") });

  const setServer = async (value) => {
    await page.evaluate((v) => {
      const el = document.querySelector(".login-server input");
      el.focus();
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await sleep(150);
    await page.evaluate(() => document.querySelector(".login-server input")?.blur());
    await sleep(900);
  };
  // 非法地址
  await setServer("ftp://bad.example");
  const invalid = await page.evaluate(() => ({
    error: document.querySelector(".login-server-error")?.textContent?.trim() || "",
    stored: localStorage.getItem("couple_api_base") || "",
    value: document.querySelector(".login-server input")?.value || "",
  }));
  report.invalid = invalid;
  if (!invalid.error.includes("http://") || invalid.stored === "ftp://bad.example") failures.push(`非法服务器地址未被拦截：${JSON.stringify(invalid)}`);

  // 改成局域网地址（合法、可保存）
  await setServer("http://192.168.3.6:8088");
  const lan = await page.evaluate(() => ({
    stored: localStorage.getItem("couple_api_base") || "",
    value: document.querySelector(".login-server input")?.value || "",
    error: document.querySelector(".login-server-error")?.textContent?.trim() || "",
  }));
  report.lan = lan;
  if (lan.stored !== "http://192.168.3.6:8088") failures.push(`服务器地址未写入 localStorage：${JSON.stringify(lan)}`);

  // 改回 HTTPS 并登录
  await setServer(API);
  await page.type('.login-form input[type="text"]', "小明");
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.evaluate(() => document.querySelector('.login-form button[type="submit"]')?.click());
  await page.waitForSelector(".app .topbar", { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 15000 }).catch(() => {});
  await sleep(500);
  const after = await page.evaluate(() => ({
    topbar: document.querySelector(".topbar")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 40) || "",
    stored: localStorage.getItem("couple_api_base") || "",
    pill: document.querySelector(".pill")?.textContent || "",
  }));
  report.afterLogin = after;
  if (after.stored !== API) failures.push(`恢复默认服务器地址后 localStorage 异常：${after.stored}`);
  if (!after.pill.includes("已连接")) failures.push(`原生壳登录后未连接：${after.pill}`);
  if (errs.length) failures.push(`pageerror：${errs.slice(0, 2).join(" | ")}`);
  await page.screenshot({ path: path.join(SHOTS, "native-login-server.png") });
  report.pageErrors = errs.length;
} finally {
  await browser.close();
}
console.log("\n===== 原生壳登录页校验 =====");
for (const [k, v] of Object.entries(report)) console.log(k + ":", JSON.stringify(v));
if (failures.length) {
  console.log("FAILURES:");
  for (const f of failures) console.log(" -", f);
  process.exitCode = 1;
} else {
  console.log("全部通过：原生壳登录页「服务器地址」默认值/非法拦截/保存与恢复/登录连接 + AGPL 链接");
}
