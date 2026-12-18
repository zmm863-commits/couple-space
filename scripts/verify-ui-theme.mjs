// SPDX-License-Identifier: AGPL-3.0-only
// 开发周期 007 验收：社区手账风落地（奶油蜜桃默认主题 + 夜幕极光）+ 拍立得相册 + 双人头像 + 今日情话 + 粒子
// 前置：测试用户小明/小红 + 演示数据（node scripts/seed-demo.mjs）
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

const launch = () =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    protocolTimeout: 60000,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

const failures = [];
const report = {};

function watch(page, label) {
  page.on("pageerror", (err) => {
    console.error(`[${label}] pageerror:`, err.message);
    failures.push(`${label}: pageerror ${err.message}`);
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

const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name) });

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
  await sleep(450);
}

async function waitImages(page) {
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".photo-card img, .together-cover, .lightbox-inner img")].every((el) =>
          el.classList.contains("together-cover") ? true : el.complete && el.naturalWidth > 0,
        ),
      { timeout: 9000 },
    )
    .catch(() => {});
  await sleep(400);
}

async function metrics(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const theme = doc.dataset.theme;
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const topbar = document.querySelector(".topbar")?.getBoundingClientRect();
    const dock = document.querySelector(".tabs")?.getBoundingClientRect();
    const rootVar = getComputedStyle(doc).getPropertyValue("--text").trim();
    return {
      theme,
      bodyBg,
      textColorVar: rootVar,
      innerWidth: window.innerWidth,
      scrollWidth: doc.scrollWidth,
      overflowX: doc.scrollWidth > window.innerWidth + 1,
      topbarHeight: Math.round(topbar?.height || 0),
      dockBottomGap: dock ? Math.round(window.innerHeight - dock.bottom) : null,
      petals: document.querySelectorAll(".petal").length,
      themeBtn: Boolean(document.querySelector(".theme-toggle")),
    };
  });
}

async function main() {
  // —— 未登录：奶油蜜桃登录页（满员：登录模式 + 二维码） ——
  const b0 = await launch();
  try {
    const p = await mobilePage(b0);
    watch(p, "login");
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".login-card", { timeout: 12000 });
    await p.waitForSelector(".login-qr img", { timeout: 8000 });
    await sleep(800);
    const m = await p.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      petals: document.querySelectorAll(".petal").length,
      themeBtn: Boolean(document.querySelector(".login-theme-toggle")),
      brandFont: getComputedStyle(document.querySelector(".login-brand")).fontFamily,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      cardBg: getComputedStyle(document.querySelector(".login-card")).backgroundImage.slice(0, 60),
    }));
    report.login = m;
    if (m.theme !== "sweet") failures.push(`login: 默认主题不是 sweet（${m.theme}）`);
    if (!m.themeBtn) failures.push("login: 缺少主题切换按钮");
    if (m.petals < 6) failures.push(`login: 花瓣粒子数量 ${m.petals}`);
    if (!/Songti|STSong|Noto Serif|Georgia|serif/i.test(m.brandFont)) failures.push(`login: 品牌未用衬线字体 ${m.brandFont}`);
    if (m.overflowX) failures.push("login: 横向溢出");
    await shot(p, "theme-sweet-login.png");
  } finally {
    await b0.close();
  }

  const browser = await launch();
  let styleHandle = null;
  try {
    const page = await mobilePage(browser);
    watch(page, "main");
    await login(page, "小明");

    // 默认主题 & 各页
    report.cinema = await metrics(page);
    await shot(page, "theme-sweet-cinema.png");
    await clickTab(page, "一起听");
    await sleep(600);
    await shot(page, "theme-sweet-music.png");
    await clickTab(page, "聊天");
    await page.waitForSelector(".chat-list", { timeout: 8000 });
    await sleep(500);
    await page.evaluate(() => {
      const list = document.querySelector(".chat-list");
      if (list) list.scrollTop = list.scrollHeight;
    });
    await sleep(400);
    report.chat = await metrics(page);
    await shot(page, "theme-sweet-chat.png");
    await clickTab(page, "游戏");
    await page.waitForSelector(".game-card", { timeout: 8000 });
    await sleep(400);
    report.games = await metrics(page);
    await shot(page, "theme-sweet-games.png");
    await clickByText(page, ".game-card .btn.primary", "去抽一张");
    await page.waitForSelector(".activity-piles", { timeout: 6000 });
    await sleep(500);
    await shot(page, "theme-sweet-activity.png");
    await clickByText(page, ".game-actions .btn", "返回游戏列表");
    await page.waitForSelector(".game-card", { timeout: 6000 });
    await clickByText(page, ".game-card .btn.primary", "回答今天的问题");
    await page.waitForSelector(".daily-card", { timeout: 6000 });
    await sleep(500);
    await shot(page, "theme-sweet-daily.png");
    await clickTab(page, "下载");
    await sleep(600);
    report.downloads = await metrics(page);
    await shot(page, "theme-sweet-downloads.png");

    // 回忆 hero + 拍立得 / 网格
    await clickTab(page, "回忆");
    await page.waitForSelector(".memories-page", { timeout: 8000 });
    await page.waitForSelector(".photo-card", { timeout: 8000 });
    await waitImages(page);
    await sleep(500);
    const heroInfo = await page.evaluate(() => {
      const card = document.querySelector(".together-card");
      const r = card?.getBoundingClientRect();
      const quote = document.querySelector(".love-quote blockquote")?.textContent || "";
      const cover = document.querySelector(".together-cover");
      const avatars = [...document.querySelectorAll(".couple-avatar")].map((el) => el.textContent.trim());
      const names = document.querySelector(".together-names")?.textContent?.replace(/\s+/g, " ").trim() || "";
      return {
        heroHeight: Math.round(r?.height || 0),
        quote,
        quoteFont: document.querySelector(".love-quote blockquote")
          ? getComputedStyle(document.querySelector(".love-quote blockquote")).fontFamily
          : "",
        hasCover: Boolean(cover),
        avatars,
        names,
        numberFont: document.querySelector(".together-number")
          ? getComputedStyle(document.querySelector(".together-number")).fontFamily
          : "",
        polaroid: Boolean(document.querySelector(".photo-grid.polaroid")),
        viewBtn: document.querySelector(".photo-view-btn")?.textContent?.trim() || "",
      };
    });
    report.hero = heroInfo;
    report.memories = await metrics(page);
    if (heroInfo.avatars.length !== 2) failures.push(`回忆 hero 双人头像数量 ${heroInfo.avatars.length}`);
    if (heroInfo.quote.length < 5) failures.push("今日情话为空");
    if (!heroInfo.hasCover) failures.push("回忆 hero 没有封面照片");
    if (!/Songti|STSong|Noto Serif|Georgia|serif/i.test(heroInfo.numberFont)) failures.push("天数数字未用衬线字体");
    if (!heroInfo.polaroid) failures.push("相册默认不是拍立得视图");
    await shot(page, "theme-sweet-memories.png");

    // 隐藏 hero（仅截图段内容）后截相册
    styleHandle = await page.addStyleTag({ content: ".memories-hero,.love-quote{display:none!important}" });
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitImages(page);
    await sleep(500);
    await shot(page, "theme-sweet-polaroid.png");

    // 切换网格
    await page.click(".photo-view-btn");
    await sleep(500);
    const gridMode = await page.evaluate(() => ({
      polaroid: Boolean(document.querySelector(".photo-grid.polaroid")),
      viewBtn: document.querySelector(".photo-view-btn")?.textContent?.trim() || "",
    }));
    report.gridMode = gridMode;
    if (gridMode.polaroid) failures.push("点击后未切换到网格视图");
    await waitImages(page);
    await shot(page, "theme-sweet-grid.png");
    // 切回拍立得
    await page.click(".photo-view-btn");
    await sleep(500);
    const backPolaroid = await page.evaluate(() => Boolean(document.querySelector(".photo-grid.polaroid")));
    if (!backPolaroid) failures.push("未切回拍立得视图");

    // 其它分段
    for (const [label, file] of [
      ["纪念日", "theme-sweet-dates.png"],
      ["爱情树", "theme-sweet-tree.png"],
      ["愿望", "theme-sweet-wishes.png"],
      ["日记", "theme-sweet-diaries.png"],
    ]) {
      const name = label === "愿望" ? "一起做的事" : label;
      await clickSection(page, name);
      await sleep(550);
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(250);
      await shot(page, file);
    }
    await clickSection(page, "相册");

    // 移除注入样式，回到顶部
    if (styleHandle) {
      await styleHandle.evaluate((el) => el.remove());
      styleHandle = null;
    }
    await page.evaluate(() => window.scrollTo(0, 0));

    // 切换成夜幕极光
    const beforeToggle = await page.evaluate(() => document.documentElement.dataset.theme);
    await page.click(".theme-toggle");
    await sleep(500);
    const afterToggle = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem("couple_theme"),
      metaTheme: document.querySelector('meta[name="theme-color"]')?.content,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }));
    report.toggleDark = { beforeToggle, afterToggle };
    if (afterToggle.theme !== "dark") failures.push("点击主题按钮后未切到 dark");
    if (afterToggle.stored !== "dark") failures.push("localStorage 未记住 dark");

    // 深色截图
    await clickTab(page, "一起看");
    await sleep(700);
    await shot(page, "theme-dark-cinema.png");
    await clickTab(page, "聊天");
    await page.waitForSelector(".chat-list", { timeout: 8000 });
    await sleep(600);
    await shot(page, "theme-dark-chat.png");
    await clickTab(page, "回忆");
    await page.waitForSelector(".photo-card", { timeout: 8000 });
    await waitImages(page);
    await sleep(600);
    await shot(page, "theme-dark-memories.png");

    // 切回奶油蜜桃并验证刷新后保持
    await page.click(".theme-toggle");
    await sleep(500);
    const backSweet = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem("couple_theme"),
    }));
    report.toggleSweet = backSweet;
    if (backSweet.theme !== "sweet") failures.push("再次切换未回到 sweet");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await sleep(900);
    const afterReload = await page.evaluate(() => document.documentElement.dataset.theme);
    report.afterReload = afterReload;
    if (afterReload !== "sweet") failures.push(`刷新后主题未保持 sweet（${afterReload}）`);

    // 深色持久化检测（切 dark → reload → 应仍 dark → 切回 sweet）
    await page.click(".theme-toggle");
    await sleep(400);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await sleep(700);
    const darkPersist = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }));
    report.darkPersist = darkPersist;
    if (darkPersist.theme !== "dark") failures.push("深色主题刷新后未保持");
    await page.click(".theme-toggle");
    await sleep(400);

    // 桌面 1440×900（sweet）
    const desktop = await browser.newPage();
    watch(desktop, "desktop");
    await desktop.setViewport({ width: 1440, height: 900 });
    await desktop.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await desktop.waitForSelector(".app .topbar", { timeout: 12000 });
    await desktop.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
      timeout: 12000,
    });
    await sleep(1000);
    const dTop = await desktop.evaluate(() => {
      const tabs = document.querySelector(".tabs");
      const r = tabs.getBoundingClientRect();
      return {
        theme: document.documentElement.dataset.theme,
        tabsPosition: getComputedStyle(tabs).position,
        tabsTop: Math.round(r.top),
        tabCount: document.querySelectorAll(".tabs .tab").length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        petals: document.querySelectorAll(".petal").length,
      };
    });
    report.desktop = dTop;
    if (dTop.tabsPosition !== "static" || dTop.tabsTop > 200) failures.push("桌面 tabs 布局异常");
    if (dTop.overflowX) failures.push("桌面横向溢出");
    await desktop.screenshot({ path: path.join(SHOTS, "theme-sweet-desktop.png") });
    await desktop.evaluate(() => {
      [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click();
    });
    await desktop.waitForSelector(".photo-card", { timeout: 8000 });
    await sleep(1200);
    await desktop.screenshot({ path: path.join(SHOTS, "theme-sweet-desktop-memories.png") });
  } finally {
    await browser.close();
  }

  // 汇总
  console.log("\n===== 主题验收报告 =====");
  for (const [k, v] of Object.entries(report)) {
    console.log(k + ":", JSON.stringify(v));
  }
  const pageKeys = ["cinema", "chat", "games", "downloads", "memories"];
  for (const k of pageKeys) {
    const m = report[k];
    if (m && m.overflowX) failures.push(`${k}: 横向溢出 ${m.scrollWidth}/${m.innerWidth}`);
    if (m && m.theme !== "sweet") failures.push(`${k}: 主题不是 sweet（${m.theme}）`);
  }
  if (report.cinema && !report.cinema.themeBtn) failures.push("顶栏缺少主题按钮");
  if (report.cinema && report.cinema.dockBottomGap !== 10) failures.push(`Dock 底部间距异常 ${report.cinema.dockBottomGap}`);
  if (report.cinema && report.cinema.topbarHeight !== 54) failures.push(`顶栏高度异常 ${report.cinema.topbarHeight}`);

  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  } else {
    console.log("\n全部通过：默认奶油蜜桃主题、衬线标题、花瓣粒子、双人头像+封面+情话、拍立得/网格切换、深色切换与持久化、桌面回归");
  }
}

main().catch((err) => {
  console.error("\n主题验收异常:", err.message);
  process.exitCode = 1;
});
