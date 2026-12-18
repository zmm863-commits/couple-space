// SPDX-License-Identifier: AGPL-3.0-only
// 更名验收：App 名称「双人小窝」——页面标题 / 登录页 / manifest / Service Worker / 登录后顶栏 / 桌面
// 前置：先跑 seed-demo（用于登录后检查）；BASE 默认 http://192.168.3.6:8088
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const NAME = "双人小窝";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { shots: [] };

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name) });
  report.shots.push(name);
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    headless: true,
    protocolTimeout: 60000,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  const pageErrors = [];
  try {
    // —— 未登录（登录页）——
    const page = await browser.newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".login-card", { timeout: 12000 });
    await sleep(500);
    const loginCheck = await page.evaluate(async () => {
      const manifest = await (await fetch("/manifest.webmanifest")).json();
      const sw = await (await fetch("/sw.js")).text();
      const card = document.querySelector(".login-card")?.textContent || "";
      return {
        title: document.title,
        appleTitle: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content || "",
        manifestName: manifest.name,
        manifestShort: manifest.short_name,
        swHasName: sw.includes("双人小窝"),
        swHasOld: sw.includes("双人窝"),
        loginCardHasName: card.includes("双人小窝"),
        loginCardHasOld: card.includes("双人窝"),
        titleInputs: [...document.querySelectorAll("input")].length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    report.login = loginCheck;
    for (const [k, v] of Object.entries({
      "页面标题": loginCheck.title.includes(NAME),
      "apple-title": loginCheck.appleTitle === NAME,
      "manifest.name": loginCheck.manifestName === NAME,
      "manifest.short_name": loginCheck.manifestShort === NAME,
      "sw.js 含新名且无旧名": loginCheck.swHasName && !loginCheck.swHasOld,
      "登录页含新名且无旧名": loginCheck.loginCardHasName && !loginCheck.loginCardHasOld,
    })) {
      if (!v) failures.push(`登录前校验失败：${k}`);
    }
    if (loginCheck.overflowX) failures.push("登录页横向溢出");
    await shot(page, "brand-login.png");

    // 提前检查 manifest icons 仍可用
    const icons = await page.evaluate(async () => {
      const m = await (await fetch("/manifest.webmanifest")).json();
      return m.icons.map((i) => i.src);
    });
    for (const src of icons) {
      const r = await page.evaluate(async (s) => (await fetch(s)).status, src);
      if (r !== 200) failures.push(`manifest 图标不可用：${src} (${r})`);
    }

    // —— 登录后（应用内顶栏）——
    await page.type('.login-form input[type="text"]', "小明");
    await page.type('.login-form input[type="password"]', "test1234");
    await page.click('.login-form button[type="submit"]');
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 });
    await sleep(800);
    const appCheck = await page.evaluate(() => ({
      title: document.title,
      brand: document.querySelector(".brand, .logo")?.textContent?.replace(/\s+/g, " ").trim() || "",
      topbar: document.querySelector(".topbar")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 60) || "",
      hasOld: (document.body.textContent || "").includes("双人窝"),
    }));
    report.app = appCheck;
    if (!appCheck.brand.includes(NAME) && !appCheck.topbar.includes(NAME)) failures.push(`应用内顶栏未显示新名：${appCheck.topbar}`);
    if (appCheck.hasOld) failures.push("应用内仍有旧名「双人窝」");
    await shot(page, "brand-app.png");

    // —— 桌面 1440×900 ——
    const ctxD = await browser.createBrowserContext();
    const desktop = await ctxD.newPage();
    desktop.on("pageerror", (e) => pageErrors.push("D: " + e.message));
    await desktop.setViewport({ width: 1440, height: 900 });
    await desktop.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await desktop.waitForSelector(".login-card", { timeout: 12000 });
    await desktop.type('.login-form input[type="text"]', "小明");
    await desktop.type('.login-form input[type="password"]', "test1234");
    await desktop.click('.login-form button[type="submit"]');
    await desktop.waitForSelector(".app .topbar", { timeout: 12000 });
    await sleep(900);
    const dCheck = await desktop.evaluate(() => ({
      title: document.title,
      topbar: document.querySelector(".topbar")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 50) || "",
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.desktop = dCheck;
    if (!dCheck.topbar.includes(NAME)) failures.push("桌面顶栏未显示新名");
    if (dCheck.overflowX) failures.push("桌面横向溢出");
    await shot(desktop, "brand-desktop.png");

    if (pageErrors.length) failures.push(`pageerror：${pageErrors.slice(0, 2).join(" | ")}`);
    report.pageErrors = pageErrors.length;
  } finally {
    await browser.close();
  }

  console.log("\n===== 「双人小窝」更名验收报告 =====");
  for (const [k, v] of Object.entries(report)) {
    if (k === "shots") continue;
    console.log(k + ":", JSON.stringify(v));
  }
  console.log("shots:", report.shots.join(", "));
  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  } else {
    console.log("\n全部通过：页面标题 / apple-title / manifest / sw.js / 登录页 / 应用内顶栏 / 桌面（无旧名、无溢出、无 pageerror）");
  }
}

main().catch((e) => {
  console.error("更名验收异常:", e.message);
  process.exitCode = 1;
});
