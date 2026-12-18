// SPDX-License-Identifier: AGPL-3.0-only
// 桌面端回归冒烟（1440×900）：确认 Phase 5 移动端样式未破坏桌面布局与各页渲染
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  protocolTimeout: 60000,
  args: ["--no-sandbox", "--disable-setuid-sandbox"],
});
let failures = 0;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 12000 });
  const loginLayout = await page.evaluate(() => {
    const card = document.querySelector(".login-card")?.getBoundingClientRect();
    return { cardWidth: Math.round(card?.width || 0), scrollWidth: document.documentElement.scrollWidth };
  });
  console.log("login:", JSON.stringify(loginLayout));
  await page.type('.login-form input[type="text"]', "小明");
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 12000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 12000,
  });
  await sleep(900);
  const top = await page.evaluate(() => {
    const tabs = document.querySelector(".tabs");
    const r = tabs.getBoundingClientRect();
    const topbar = document.querySelector(".topbar").getBoundingClientRect();
    return {
      tabsPosition: getComputedStyle(tabs).position,
      tabsTop: Math.round(r.top),
      tabsHeight: Math.round(r.height),
      topbarHeight: Math.round(topbar.height),
      tabCount: document.querySelectorAll(".tabs .tab").length,
      svgCount: document.querySelectorAll(".tabs .tab-icon svg").length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  console.log("top:", JSON.stringify(top));
  if (top.tabsPosition === "fixed" || top.tabsTop > 200) {
    console.log("FAIL: 桌面 tabs 不应变成底部固定");
    failures += 1;
  }
  if (top.tabCount !== 6 || top.svgCount !== 6) {
    console.log("FAIL: tab 图标数量异常");
    failures += 1;
  }

  const tabs = [
    ["一起看", ".cinema-layout"],
    ["一起听", ".cinema-layout"],
    ["聊天", ".chat-list"],
    ["游戏", ".game-card"],
    ["回忆", ".memories-page"],
    ["下载", ".downloads-page"],
  ];
  for (const [label, sel] of tabs) {
    await page.evaluate((text) => {
      [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text))?.click();
    }, label);
    try {
      await page.waitForSelector(sel, { timeout: 8000 });
    } catch {
      console.log(`FAIL: ${label} 渲染缺少 ${sel}`);
      failures += 1;
      continue;
    }
    await sleep(500);
    const info = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollWidth: document.documentElement.scrollWidth,
      bodyH: document.body.scrollHeight,
    }));
    console.log(`${label}:`, JSON.stringify(info));
    if (info.overflowX) {
      console.log(`FAIL: ${label} 桌面横向溢出 ${info.scrollWidth}`);
      failures += 1;
    }
    if (label === "回忆") {
      for (const section of ["纪念日", "一起做的事", "日记", "时光轴", "时间胶囊", "爱情树"]) {
        await page.evaluate((text) => {
          [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes(text))?.click();
        }, section);
        await sleep(500);
      }
      await page.evaluate(() => {
        [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("相册"))?.click();
      });
      await sleep(600);
      await page.screenshot({ path: path.join(SHOTS, "desktop-after-phase5.png") });
    }
  }
  if (errors.length) {
    console.log("FAIL: pageerror:", errors.slice(0, 4));
    failures += errors.length;
  }
  console.log(failures ? `\n桌面回归失败 ${failures} 项` : "\n桌面回归通过（6 个 tab 渲染正常、顶部布局未受影响、无横向溢出、无页面错误）");
  if (failures) process.exitCode = 1;
} finally {
  await browser.close();
}
