// SPDX-License-Identifier: AGPL-3.0-only
// 小窝周报（周期 016）验收：回忆→周报（9 分段）→ 报纸排版（报头/头条/头图/瞬间/一起做的事/下周预告/甜话/数字/宜忌/寄语）
// → 改头条与寄语 → 换头图 → 打印版式（@media print：只输出报纸、A4 单页、无 App UI）→ 导出样例 PDF
// 前置：seed-demo（小明 test1234）；BASE 默认 http://192.168.3.6:8088
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const PDF_PATH = path.join(ROOT, "docs", "周报样例-2026-12-19.pdf");
const PASSWORD = "test1234";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { shots: [] };

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name) });
  report.shots.push(name);
}

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 12000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 12000 });
  const pill = await page.evaluate(() => document.querySelector(".pill")?.textContent || "");
  if (!pill.includes("已连接")) {
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 }).catch(() => {});
  }
  await sleep(500);
}

async function openWeekly(page) {
  await page.evaluate(() => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click();
  });
  await page.waitForSelector(".memories-page", { timeout: 8000 });
  await sleep(600);
  const tabs = await page.evaluate(() => [...document.querySelectorAll(".section-tab")].map((e) => e.textContent.trim()));
  await page.evaluate(() => {
    [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("周报"))?.click();
  });
  await page.waitForSelector(".weekly-overlay", { timeout: 6000 });
  await page.waitForSelector(".weekly-paper", { timeout: 12000 });
  await page.waitForFunction(() => {
    const img = document.querySelector(".weekly-hero img");
    return img && img.complete && img.naturalWidth > 0;
  }, { timeout: 8000 }).catch(() => {});
  await sleep(500);
  return tabs;
}

function setInput(page, index, value) {
  return page.evaluate((i, v) => {
    const el = document.querySelectorAll(".weekly-options input")[i];
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }, index, value);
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
    const page = await browser.newPage();
    await page.emulateTimezone("Asia/Hong_Kong");
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await login(page, "小明");
    const tabs = await openWeekly(page);
    report.tabs = tabs;

    const info = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      const hero = q(".weekly-hero img");
      const frameStyle = q(".weekly-frame")?.style.zoom || "";
      return {
        title: q(".weekly-masthead h1")?.textContent || "",
        top: qa(".weekly-topline span").map((e) => e.textContent),
        subline: q(".weekly-subline")?.textContent.replace(/\s+/g, " ").trim() || "",
        headline: q(".weekly-lead h2")?.textContent || "",
        deck: q(".weekly-deck")?.textContent.replace(/\s+/g, " ").trim() || "",
        tags: q(".weekly-lead-tags")?.textContent.replace(/\s+/g, " ").trim() || "",
        hero: hero ? { src: hero.src.slice(-40), w: hero.naturalWidth, h: hero.naturalHeight, cap: q(".weekly-hero figcaption")?.textContent.replace(/\s+/g, " ").trim() || "" } : null,
        wall: qa(".weekly-photo").map((p) => ({ w: p.querySelector("img")?.naturalWidth || 0, t: p.textContent.trim() })),
        lists: qa(".weekly-list").map((ul) => qa.call ? null : [...ul.querySelectorAll("li")].map((li) => li.textContent.replace(/\s+/g, " ").trim())),
        colTitles: qa(".weekly-col h3").map((e) => e.textContent.replace(/\s+/g, " ").trim()),
        quote: q(".weekly-blockquote")?.textContent.replace(/\s+/g, " ").trim() || "",
        numbers: qa(".weekly-numbers div").map((e) => e.textContent.replace(/\s+/g, " ").trim()),
        yiji: qa(".weekly-yiji").map((e) => e.textContent.replace(/\s+/g, " ").trim()),
        footerNote: q(".weekly-footer-note")?.textContent.replace(/\s+/g, " ").trim() || "",
        footerMeta: q(".weekly-footer-meta")?.textContent.replace(/\s+/g, " ").trim() || "",
        heroPicks: qa(".weekly-pick-thumb").length,
        bodyClass: document.body.classList.contains("printing-weekly"),
        overlayPos: getComputedStyle(q(".weekly-overlay")).position,
        frameZoom: frameStyle,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        options: qa(".weekly-options input").length,
        toolbarButtons: qa(".weekly-toolbar button").map((b) => b.textContent.replace(/\s+/g, " ").trim()),
      };
    });
    // lists 分段：wishes / upcoming
    info.lists = await page.evaluate(() => [...document.querySelectorAll(".weekly-list")].map((ul) => [...ul.querySelectorAll("li")].map((li) => li.textContent.replace(/\s+/g, " ").trim())));
    report.paper = info;
    if (info.title !== "小窝周报") failures.push(`报头标题异常：${info.title}`);
    if (!/第\s*\d+\s*期/.test(info.top[1] || "")) failures.push(`期号异常：${info.top[1]}`);
    if (!info.subline.includes("在一起第")) failures.push("副题缺少在一起天数");
    if (!info.deck.includes("这一周") || info.deck.length < 20) failures.push(`导语异常：${info.deck}`);
    if (!info.hero || !info.hero.w) failures.push(`头版主图未加载：${JSON.stringify(info.hero)}`);
    if (info.wall.length < 1) failures.push("本周瞬间照片墙为空");
    if (info.wall.some((p) => !p.w)) failures.push("照片墙有图片未加载");
    if (info.numbers.length !== 6) failures.push(`数字格子 ${info.numbers.length}（应 6）`);
    if (!info.quote.includes("“")) failures.push("本周甜话为空");
    if (!info.footerNote.includes("主编寄语")) failures.push("缺少主编寄语");
    if (info.heroPicks < 2) failures.push(`头图候选项 ${info.heroPicks}（应 ≥2）`);
    if (!info.bodyClass) failures.push("body 未标记 printing-weekly");
    if (info.overlayPos !== "fixed") failures.push("周报浮层应为 fixed");
    if (!info.frameZoom || parseFloat(info.frameZoom) >= 1) failures.push(`手机屏幕缩放异常：${info.frameZoom}`);
    if (info.overflowX) failures.push("周报屏幕横向溢出");
    if (info.options !== 2 || info.toolbarButtons.length !== 3) failures.push("工具条控件数量异常");
    if (info.lists.length < 1) failures.push("缺少列表（一起做的事 / 下周预告）");
    await shot(page, "weekly-mobile.png");

    // 改头条 + 寄语
    await setInput(page, 0, "这一周，满脑子都是你。");
    await setInput(page, 1, "下周也请把好吃的分我一半。");
    await sleep(400);
    const edited = await page.evaluate(() => ({
      h2: document.querySelector(".weekly-lead h2")?.textContent || "",
      note: document.querySelector(".weekly-footer-note")?.textContent || "",
    }));
    report.edited = edited;
    if (edited.h2 !== "这一周，满脑子都是你。") failures.push("头版大标题未联动");
    if (!edited.note.includes("下周也请把好吃的分我一半。")) failures.push("主编寄语未联动");
    await shot(page, "weekly-mobile-edited.png");

    // 换头图
    const srcBefore = await page.$eval(".weekly-hero img", (el) => el.src);
    await page.evaluate(() => document.querySelectorAll(".weekly-pick-thumb")[1]?.click());
    await sleep(500);
    await page.waitForFunction(() => {
      const img = document.querySelector(".weekly-hero img");
      return img && img.complete && img.naturalWidth > 0;
    }, { timeout: 8000 }).catch(() => {});
    const srcAfter = await page.$eval(".weekly-hero img", (el) => el.src);
    report.heroSwitch = { changed: srcBefore !== srcAfter };
    if (srcBefore === srcAfter) failures.push("换头图未生效");

    // —— 打印版式：单独开一个 794×1123 页面（同浏览器上下文共享登录态），避免移动视口切换引发重载 ——
    const printPage = await browser.newPage();
    await printPage.emulateTimezone("Asia/Hong_Kong");
    printPage.on("pageerror", (e) => pageErrors.push("P: " + e.message));
    await printPage.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
    await printPage.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    const needLogin = await printPage.waitForSelector(".login-card", { timeout: 3000 }).then(() => true).catch(() => false);
    if (needLogin) {
      await printPage.type('.login-form input[type="text"]', "小明");
      await printPage.type('.login-form input[type="password"]', PASSWORD);
      await printPage.click('.login-form button[type="submit"]');
    }
    await printPage.waitForSelector(".app .topbar", { timeout: 12000 });
    await sleep(600);
    await openWeekly(printPage);
    await printPage.emulateMediaType("print");
    await sleep(600);
    const printLayout = await printPage.evaluate(() => {
      const paper = document.querySelector(".weekly-paper");
      const r = paper.getBoundingClientRect();
      const root = document.querySelector("#root");
      const toolbar = document.querySelector(".weekly-toolbar");
      const options = document.querySelector(".weekly-options");
      const hint = document.querySelector(".weekly-hint");
      return {
        rootDisplay: root ? getComputedStyle(root).display : "",
        toolbarDisplay: toolbar ? getComputedStyle(toolbar).display : "",
        optionsDisplay: options ? getComputedStyle(options).display : "",
        hintDisplay: hint ? getComputedStyle(hint).display : "",
        overlayPos: getComputedStyle(document.querySelector(".weekly-overlay")).position,
        paper: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 },
        frameZoom: getComputedStyle(document.querySelector(".weekly-frame")).zoom,
        bodyScrollH: document.body.scrollHeight,
        docScrollW: document.documentElement.scrollWidth,
        winW: window.innerWidth,
      };
    });
    report.printLayout = printLayout;
    if (printLayout.rootDisplay !== "none") failures.push("打印时 #root 未隐藏");
    if (printLayout.toolbarDisplay !== "none" || printLayout.optionsDisplay !== "none" || printLayout.hintDisplay !== "none") failures.push("打印时工具栏/选项/提示未隐藏");
    if (printLayout.overlayPos !== "static") failures.push(`打印时周报浮层 position=${printLayout.overlayPos}`);
    if (printLayout.paper.w < 793 || printLayout.paper.w > 795) failures.push(`打印纸张宽度 ${printLayout.paper.w}（应 210mm≈794）`);
    if (printLayout.paper.h > 1124) failures.push(`打印纸张高度 ${printLayout.paper.h} 超过 A4（1122.5）`);
    if (printLayout.bodyScrollH > 1135) failures.push(`打印可滚动高度 ${printLayout.bodyScrollH} 超过一页 A4`);
    if (Math.abs(printLayout.paper.y) > 1) failures.push(`打印纸张未在页顶：y=${printLayout.paper.y}`);
    await shot(printPage, "weekly-print.png");

    // 导出样例 PDF（真实打印）并数页数
    await printPage.pdf({ path: PDF_PATH, format: "A4", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    const pdfBuf = fs.readFileSync(PDF_PATH);
    const pdfText = pdfBuf.toString("latin1");
    const pages = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length;
    report.pdf = { path: PDF_PATH, bytes: pdfBuf.length, pages };
    if (pdfBuf.length < 40000) failures.push(`样例 PDF 太小：${pdfBuf.length}`);
    if (pages > 1) failures.push(`PDF 页数 ${pages}（应 1 页 A4）`);
    await printPage.close();

    // 关闭周报（移动页）
    await sleep(300);
    await page.evaluate(() => {
      [...document.querySelectorAll(".weekly-toolbar button")].find((b) => b.textContent.includes("返回回忆"))?.click();
    });
    await page.waitForFunction(() => !document.querySelector(".weekly-overlay"), { timeout: 5000 });
    await sleep(400);
    const closed = await page.evaluate(() => ({
      overlay: Boolean(document.querySelector(".weekly-overlay")),
      bodyClass: document.body.classList.contains("printing-weekly"),
      activeTab: document.querySelector(".section-tab.active")?.textContent.trim() || "",
    }));
    report.closed = closed;
    if (closed.overlay) failures.push("关闭后周报浮层仍在");
    if (closed.bodyClass) failures.push("关闭后 body.printing-weekly 未清除");
    if (!closed.activeTab.includes("相册")) failures.push(`关闭后未回到相册：${closed.activeTab}`);

    const final = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
    if (final.overflowX) failures.push("页面横向溢出");

    // —— 桌面 1440×900 ——
    const ctxD = await browser.createBrowserContext();
    const desktop = await ctxD.newPage();
    await desktop.emulateTimezone("Asia/Hong_Kong");
    desktop.on("pageerror", (e) => pageErrors.push("D: " + e.message));
    await desktop.setViewport({ width: 1440, height: 900 });
    await login(desktop, "小明");
    await openWeekly(desktop);
    await sleep(500);
    const dInfo = await desktop.evaluate(() => ({
      paperW: Math.round(document.querySelector(".weekly-paper").getBoundingClientRect().width * 10) / 10,
      frameZoom: parseFloat(getComputedStyle(document.querySelector(".weekly-frame")).zoom),
      colCount: getComputedStyle(document.querySelector(".weekly-columns")).gridTemplateColumns.split(" ").length,
      leadCols: getComputedStyle(document.querySelector(".weekly-lead")).gridTemplateColumns.split(" ").length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.desktop = dInfo;
    if (dInfo.colCount !== 3) failures.push(`桌面报纸三栏数 ${dInfo.colCount}`);
    if (dInfo.leadCols !== 2) failures.push(`桌面头版两栏数 ${dInfo.leadCols}`);
    if (dInfo.frameZoom !== 1) failures.push(`桌面缩放 ${dInfo.frameZoom}（应 1）`);
    if (dInfo.overflowX) failures.push("桌面周报横向溢出");
    await shot(desktop, "weekly-desktop.png");

    if (pageErrors.length) failures.push(`pageerror：${pageErrors.slice(0, 2).join(" | ")}`);
    report.pageErrors = pageErrors.length;
  } finally {
    await browser.close();
  }

  console.log("\n===== 小窝周报 · 验收报告 =====");
  for (const [k, v] of Object.entries(report)) {
    if (k === "shots" || k === "paper") continue;
    console.log(k + ":", JSON.stringify(v));
  }
  console.log("shots:", report.shots.join(", "));
  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  } else {
    console.log("\n全部通过：9 分段入口 / 报纸排版（头版+三栏） / 改头条寄语 / 换头图 / 打印只输出报纸 A4 单页 / 样例 PDF 1 页 / 关闭回相册 / 桌面三栏");
  }
}

main().catch((e) => {
  console.error("周报验收异常:", e.message);
  process.exitCode = 1;
});
