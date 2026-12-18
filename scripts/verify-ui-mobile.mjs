// SPDX-License-Identifier: AGPL-3.0-only
// 开发周期 006 验收：手机客户端视觉/布局验收（390×844，2x，触屏模拟）+ 截图 + 桌面回归
// 前置：测试用户 小明/小红 已注册并有演示数据（node scripts/seed-demo.mjs）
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
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const launch = (mobile = true) =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    protocolTimeout: 60000,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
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

async function mobilePage(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  return page;
}

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 12000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 12000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 12000,
  });
  await sleep(600);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name) });
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(700);
}

async function clickSection(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(600);
}

async function clickByText(page, selector, text) {
  await page.evaluate(
    (sel, t) => {
      [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(t))?.click();
    },
    selector,
    text,
  );
  await sleep(350);
}

async function waitImages(page) {
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".photo-card img, .lightbox-inner img, .timeline-thumb")].every(
          (img) => img.complete && img.naturalWidth > 0,
        ),
      { timeout: 8000 },
    )
    .catch(() => {});
}

async function pageMetrics(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const topbar = document.querySelector(".topbar")?.getBoundingClientRect();
    const brand = document.querySelector(".brand")?.getBoundingClientRect();
    const right = document.querySelector(".topbar-right")?.getBoundingClientRect();
    const dock = document.querySelector(".tabs")?.getBoundingClientRect();
    const tabs = [...document.querySelectorAll(".tabs .tab")].map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), x: Math.round(r.x), y: Math.round(r.bottom) };
    });
    return {
      innerWidth: window.innerWidth,
      scrollWidth: doc.scrollWidth,
      overflowX: doc.scrollWidth > window.innerWidth + 1,
      topbarHeight: Math.round(topbar?.height || 0),
      topbarOneLine: Boolean(brand && right && Math.abs(brand.top - right.top) < 14),
      dock: dock
        ? {
            top: Math.round(dock.top),
            bottomGap: Math.round(window.innerHeight - dock.bottom),
            height: Math.round(dock.height),
            radius: getComputedStyle(document.querySelector(".tabs")).borderRadius,
          }
        : null,
      tabs,
      tabSvgs: document.querySelectorAll(".tabs .tab-icon svg").length,
    };
  });
}

const report = { pages: {}, failures: [] };
let browserA = null;

async function main() {
  // —— 登录页（独立浏览器，未登录） ——
  const browserLogin = await launch();
  try {
    const loginPage = await mobilePage(browserLogin);
    watch(loginPage, "login");
    await loginPage.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await loginPage.waitForSelector(".login-card", { timeout: 12000 });
    await loginPage.waitForSelector(".login-qr img", { timeout: 8000 });
    await sleep(700);
    const loginMetrics = await pageMetrics(loginPage);
    report.pages.login = loginMetrics;
    await shot(loginPage, "mobile-login.png");
  } finally {
    await browserLogin.close();
  }

  // —— 主浏览器：小明 ——
  browserA = await launch();
  const page = await mobilePage(browserA);
  watch(page, "host");
  await login(page, "小明");

  // 一起看
  report.pages.cinema = await pageMetrics(page);
  await shot(page, "mobile-cinema.png");

  // 一起听
  await clickTab(page, "一起听");
  await sleep(900);
  report.pages.music = await pageMetrics(page);
  await shot(page, "mobile-music.png");

  // 聊天
  await clickTab(page, "聊天");
  await page.waitForSelector(".chat-list", { timeout: 8000 });
  await sleep(600);
  await page.evaluate(() => {
    const list = document.querySelector(".chat-list");
    if (list) list.scrollTop = list.scrollHeight;
  });
  await sleep(500);
  report.pages.chat = await pageMetrics(page);
  await shot(page, "mobile-chat.png");

  // 游戏列表
  await clickTab(page, "游戏");
  await page.waitForSelector(".game-card", { timeout: 8000 });
  await sleep(400);
  report.pages.games = await pageMetrics(page);
  await shot(page, "mobile-games.png");

  // 抽活动卡
  await clickByText(page, ".game-card .btn.primary", "去抽一张");
  await page.waitForSelector(".activity-piles", { timeout: 6000 });
  await sleep(500);
  await shot(page, "mobile-activity.png");
  report.pages.activity = await pageMetrics(page);

  // 每日一问
  await clickByText(page, ".game-actions .btn", "返回游戏列表");
  await page.waitForSelector(".game-card", { timeout: 6000 });
  await clickByText(page, ".game-card .btn.primary", "回答今天的问题");
  await page.waitForSelector(".daily-card", { timeout: 6000 });
  await sleep(500);
  await shot(page, "mobile-daily.png");
  report.pages.daily = await pageMetrics(page);

  // 回忆：相册 + 各分段
  await clickTab(page, "回忆");
  await page.waitForSelector(".memories-page", { timeout: 8000 });
  await page.waitForSelector(".photo-card", { timeout: 8000 });
  await waitImages(page);
  await sleep(500);
  report.pages.memories = await pageMetrics(page);
  await shot(page, "mobile-memories-top.png");

  // 灯箱（相册第一张是视频，点一张有图的照片）
  await page.evaluate(() => {
    const card = [...document.querySelectorAll(".photo-card")].find((el) => el.querySelector("img"));
    card?.click();
  });
  await page.waitForSelector(".lightbox-inner img", { timeout: 6000 });
  await sleep(500);
  await shot(page, "mobile-lightbox.png");
  await clickByText(page, ".lightbox-actions .btn", "关闭");
  await page.waitForFunction(() => !document.querySelector(".lightbox"), { timeout: 6000 });

  // 分段截图：先单独截过 hero 后，临时隐藏 hero（仅截图用注入）让分段内容占满首屏
  await page.addStyleTag({ content: ".memories-hero{display:none!important}" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await waitImages(page);
  await sleep(450);
  await shot(page, "mobile-memories-photos.png");
  for (const [label, file] of [
    ["纪念日", "mobile-memories-dates.png"],
    ["一起做的事", "mobile-memories-wishes.png"],
    ["日记", "mobile-memories-diaries.png"],
    ["时光轴", "mobile-memories-timeline.png"],
    ["时间胶囊", "mobile-memories-capsules.png"],
    ["爱情树", "mobile-memories-tree.png"],
  ]) {
    await clickSection(page, label);
    await sleep(600);
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitImages(page);
    await sleep(250);
    await shot(page, file);
  }

  // 应用内相机（全屏取景，fake 摄像头）
  await clickSection(page, "相册");
  await page.waitForSelector(".photo-toolbar", { timeout: 6000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await clickByText(page, ".photo-toolbar-actions > .btn.primary", "拍照");
  await page.waitForSelector(".camera-modal", { timeout: 8000 });
  await page.waitForFunction(
    () => {
      const v = document.querySelector(".camera-video");
      const inner = document.querySelector(".camera-inner")?.getBoundingClientRect();
      return v && v.readyState >= 2 && v.videoWidth > 0 && inner && Math.abs(inner.height - window.innerHeight) < 2;
    },
    { timeout: 12000 },
  );
  await sleep(700);
  await shot(page, "mobile-camera.png");
  await clickByText(page, ".camera-controls .btn", "取消");
  await page.waitForFunction(() => !document.querySelector(".camera-modal"), { timeout: 6000 });
  console.log("应用内相机（全屏）已截图并关闭");

  // 下载
  await clickTab(page, "下载");
  await sleep(700);
  report.pages.downloads = await pageMetrics(page);
  await shot(page, "mobile-downloads.png");

  // 通话面板 + 视频通话全屏（小红在另一独立浏览器在线）
  const browserB = await launch();
  try {
    const follower = await mobilePage(browserB);
    watch(follower, "follower");
    await login(follower, "小红");
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector('button[aria-label="通话"]')?.click();
    });
    await page.waitForSelector(".call-panel", { timeout: 6000 });
    await sleep(400);
    await shot(page, "mobile-call-panel.png");
    await clickByText(page, ".call-panel-actions .btn", "视频通话");
    await page.waitForFunction(
      () => document.querySelector(".call-overlay")?.dataset.phase === "calling",
      { timeout: 8000 },
    );
    await follower.waitForFunction(
      () => document.querySelector(".call-overlay")?.dataset.phase === "incoming",
      { timeout: 10000 },
    );
    await sleep(500);
    await shot(follower, "mobile-call-incoming.png");
    await follower.click(".call-actions .btn.primary");
    await page.waitForFunction(
      () => {
        const el = document.querySelector(".call-overlay");
        return el && el.dataset.phase === "active" && el.dataset.pc === "connected";
      },
      { timeout: 25000 },
    );
    await sleep(1000);
    report.pages.call = await pageMetrics(page);
    await shot(page, "mobile-call.png");
    await clickByText(page, ".call-actions .btn", "挂断");
    await page.waitForFunction(() => !document.querySelector(".call-overlay"), { timeout: 8000 });
  } finally {
    await browserB.close();
  }

  // —— 桌面回归（1440×900） ——
  const desktop = await browserA.newPage();
  watch(desktop, "desktop");
  await desktop.setViewport({ width: 1440, height: 900 });
  await desktop.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await sleep(1200);
  const desktopInfo = await desktop.evaluate(() => {
    const tabs = document.querySelector(".tabs")?.getBoundingClientRect();
    const topbar = document.querySelector(".topbar")?.getBoundingClientRect();
    return {
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      tabsTop: Math.round(tabs?.top || 0),
      tabsPosition: getComputedStyle(document.querySelector(".tabs")).position,
      topbarHeight: Math.round(topbar?.height || 0),
      tabCount: document.querySelectorAll(".tabs .tab").length,
      hasSvgs: document.querySelectorAll(".tabs .tab-icon svg").length,
      loggedIn: Boolean(document.querySelector(".app .topbar")),
    };
  });
  report.pages.desktop = desktopInfo;
  await desktop.screenshot({ path: path.join(SHOTS, "desktop-after-phase5.png") });

  // —— 汇总断言 ——
  const mobileKeys = ["login", "cinema", "music", "chat", "games", "activity", "daily", "memories", "downloads"];
  for (const key of mobileKeys) {
    const m = report.pages[key];
    if (!m) continue;
    if (m.overflowX) report.failures.push(`${key}: 横向溢出 scrollWidth=${m.scrollWidth} > ${m.innerWidth}`);
    if (key !== "login" && m.topbarHeight > 70) report.failures.push(`${key}: 顶栏过高 ${m.topbarHeight}px`);
    if (key !== "login" && !m.topbarOneLine) report.failures.push(`${key}: 顶栏未保持一行`);
    if (key !== "login" && (!m.dock || m.dock.bottomGap > 16 || m.tabs.length !== 6)) {
      report.failures.push(`${key}: 底部 Dock 异常 ${JSON.stringify(m.dock)} tabs=${m.tabs?.length}`);
    }
    if (key !== "login" && m.tabSvgs !== 6) report.failures.push(`${key}: Dock 图标不是 6 个 SVG`);
  }
  if (report.pages.desktop.tabsPosition === "fixed" && report.pages.desktop.tabsTop > 500) {
    report.failures.push("desktop: tabs 被移动端样式影响");
  }
  if (report.pages.desktop.scrollWidth > report.pages.desktop.width + 1) {
    report.failures.push(`desktop: 横向溢出 ${report.pages.desktop.scrollWidth}`);
  }

  console.log("\n===== 手机端验收报告 =====");
  for (const [key, m] of Object.entries(report.pages)) {
    if (key === "desktop") {
      console.log(`desktop: width=${m.width} scrollWidth=${m.scrollWidth} tabsTop=${m.tabsTop} pos=${m.tabsPosition} topbar=${m.topbarHeight} tabs=${m.tabCount} svgs=${m.hasSvgs}`);
    } else if (key === "login") {
      console.log(`login: scrollWidth=${m.scrollWidth}/${m.innerWidth} overflow=${m.overflowX}`);
    } else {
      console.log(
        `${key}: topbar=${m.topbarHeight} oneLine=${m.topbarOneLine} dock.bottomGap=${m.dock?.bottomGap} dock.h=${m.dock?.height} tabs=${m.tabs?.map((t) => t.w).join("/")} svgs=${m.tabSvgs} overflow=${m.overflowX}`,
      );
    }
  }
  if (report.failures.length) {
    console.log("\nFAILURES:");
    for (const f of report.failures) console.log(" -", f);
    process.exitCode = 1;
  } else {
    console.log("\n所有手机端布局断言通过（无横向溢出、顶栏一行、底部 Dock 6 个 SVG 图标、桌面回归正常）");
  }
}

main()
  .catch((err) => {
    console.error("\n手机端验收异常:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browserA) await browserA.close().catch(() => {});
  });
