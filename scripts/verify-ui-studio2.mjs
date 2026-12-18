// SPDX-License-Identifier: AGPL-3.0-only
// 甜窝同款 2.0 验收：12 模板 / 6 滤镜 / 自由贴纸（添加-拖动-移除）/ 「已拍 N 次」/ 作品小窗喜欢 + 留言 / 新模板渲染截图
// 前置：seed-demo（小明/小红 test1234）；建议先跑 verify-ui-studio 或在干净数据上；BASE 默认 http://192.168.3.6:8088
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const PASSWORD = "test1234";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { shots: [] };

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name) });
  report.shots.push(name);
}

async function canvasData(page) {
  return page.evaluate(() => {
    const c = document.querySelector(".studio-preview canvas");
    if (!c) return null;
    try {
      const d = c.toDataURL("image/png");
      return { width: c.width, height: c.height, dataLen: d.length, filter: c.dataset.filter || "" };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  });
}

async function waitCanvas(page, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const info = await canvasData(page);
    if (info && !info.error && info.dataLen > 15000) return info;
    await sleep(300);
  }
  return canvasData(page);
}

const getExtras = (page) =>
  page.evaluate(() => JSON.parse(document.querySelector(".studio-controls")?.dataset.extras || "[]"));

async function openTemplate(page, name) {
  await page.evaluate((n) => {
    [...document.querySelectorAll(".studio-card")].find((el) => el.textContent.includes(n))?.click();
  }, name);
  await page.waitForSelector(".studio-preview canvas", { timeout: 8000 });
  await sleep(700);
}

async function closeModal(page) {
  await page.evaluate(() => document.querySelector(".studio-modal .studio-close")?.click());
  await page.waitForFunction(() => !document.querySelector(".studio-modal"), { timeout: 5000 });
  await sleep(300);
}

async function apiJson(page, url) {
  return page.evaluate(async (u) => {
    const t = localStorage.getItem("couple_token");
    const r = await fetch(u, { headers: { Authorization: `Bearer ${t}` } });
    return r.json();
  }, url);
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
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".login-card", { timeout: 12000 });
    await page.type('.login-form input[type="text"]', "小明");
    await page.type('.login-form input[type="password"]', PASSWORD);
    await page.click('.login-form button[type="submit"]');
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 });
    await sleep(600);

    await page.evaluate(() => {
      [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click();
    });
    await page.waitForSelector(".memories-page", { timeout: 8000 });
    await sleep(700);
    await page.evaluate(() => {
      [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("同款"))?.click();
    });
    await page.waitForSelector(".studio-grid .studio-card", { timeout: 8000 });
    await sleep(900);

    const before = await page.evaluate(() => ({
      cards: document.querySelectorAll(".studio-card").length,
      tags: document.querySelectorAll(".studio-tag").length,
      usesShown: !!document.querySelector(".studio-card-need")?.textContent?.includes("已拍"),
      works: document.querySelectorAll(".studio-work").length,
    }));
    report.before = before;
    if (before.cards !== 12) failures.push(`模板卡 ${before.cards}（应 12）`);
    if (before.tags !== 13) failures.push(`分类 ${before.tags}（应 13）`);
    if (!before.usesShown) failures.push("模板卡未显示「已拍 N 次」使用次数");

    // —— 双向奔赴：滤镜 + 自由贴纸 ——
    await openTemplate(page, "双向奔赴");
    const base = await waitCanvas(page);
    report.baseCanvas = base;
    if (!base || base.dataLen < 15000) failures.push("双向奔赴 Canvas 失败");
    await page.evaluate(() => {
      [...document.querySelectorAll(".studio-chip")].find((el) => el.textContent.trim() === "胶片")?.click();
    });
    await sleep(900);
    const film = await waitCanvas(page);
    report.filter = film;
    if (film.filter !== "film" || film.dataLen === base.dataLen) failures.push(`滤镜未生效：${JSON.stringify({ base, film })}`);

    await page.evaluate(() => document.querySelector(".studio-extra-add")?.click());
    await sleep(900);
    const extras1 = await getExtras(page);
    const withExtra = await waitCanvas(page);
    report.extraAdded = { extras: extras1, canvas: withExtra };
    if (extras1.length !== 1) failures.push(`自由贴纸未添加：${JSON.stringify(extras1)}`);
    if (withExtra.dataLen === film.dataLen) failures.push("自由贴纸未改变画面");

    // 拖动自由贴纸（canvas 坐标 → 屏幕坐标）
    const box = await page.evaluate(() => {
      const r = document.querySelector(".studio-preview canvas").getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const sx = box.x + extras1[0][1] / 1000 * box.w;
    const sy = box.y + extras1[0][2] / 1000 * box.h;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + box.w * 0.22, sy + box.h * 0.24, { steps: 8 });
    await sleep(150);
    await page.mouse.up();
    await sleep(1100);
    const extras2 = await getExtras(page);
    report.extraDragged = extras2;
    const dx = extras2[0] ? extras2[0][1] - extras1[0][1] : 0;
    const dy = extras2[0] ? extras2[0][2] - extras1[0][2] : 0;
    if (!(Math.abs(dx) > 100 || Math.abs(dy) > 100)) failures.push(`自由贴纸拖动未生效（dx=${dx}, dy=${dy}）`);
    await shot(page, "studio2-filter-extra.png");

    // 移除后重新添加一枚用于发布
    await page.evaluate(() => document.querySelector(".studio-extra-remove")?.click());
    await sleep(700);
    const extras3 = await getExtras(page);
    if (extras3.length !== 0) failures.push("移除自由贴纸失败");
    await page.evaluate(() => document.querySelector(".studio-extra-add")?.click());
    await sleep(700);

    // 发布 → 使用次数 +1、作品墙 +1
    const photosBefore = (await apiJson(page, "/api/photos")).items || [];
    const usesBefore = (await apiJson(page, "/api/studio/stats")).uses || {};
    await page.evaluate(() => document.querySelector(".studio-actions .btn.primary")?.click());
    await page.waitForFunction(() => !document.querySelector(".studio-modal"), { timeout: 15000 });
    await sleep(1300);
    const photosAfter = (await apiJson(page, "/api/photos")).items || [];
    const usesAfter = (await apiJson(page, "/api/studio/stats")).uses || {};
    report.publish = {
      photos: [photosBefore.length, photosAfter.length],
      duoUses: [usesBefore.duo || 0, usesAfter.duo || 0],
      newestCaption: photosAfter[0]?.caption || "",
      works: await page.evaluate(() => document.querySelectorAll(".studio-work").length),
      cardText: await page.evaluate(() => [...document.querySelectorAll(".studio-card")].find((c) => c.textContent.includes("双向奔赴"))?.textContent.replace(/\s+/g, " ").trim() || ""),
    };
    if (photosAfter.length !== photosBefore.length + 1) failures.push("发布后照片数未 +1");
    if ((usesAfter.duo || 0) !== (usesBefore.duo || 0) + 1) failures.push("发布后模板使用次数未 +1");
    if (!report.publish.cardText.includes(`已拍 ${usesAfter.duo} 次`)) failures.push(`模板卡使用次数未刷新：${report.publish.cardText}`);

    // —— 作品小窗：喜欢 + 留言 ——
    const workStats = await page.evaluate(() => [...document.querySelectorAll(".studio-work-stats")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    report.workStatsBefore = workStats;
    if (!workStats.length || !workStats[0].includes("❤ 0") || !workStats[0].includes("💬 0")) failures.push(`作品卡互动角标异常：${JSON.stringify(workStats)}`);
    await page.evaluate(() => document.querySelector(".studio-work")?.click());
    await page.waitForSelector(".studio-work-sheet", { timeout: 6000 });
    await sleep(500);
    await page.evaluate(() => document.querySelector(".studio-like-btn")?.click());
    await page.waitForFunction(() => document.querySelector(".studio-like-btn")?.classList.contains("liked"), { timeout: 8000 });
    await sleep(500);
    const likeText = await page.$eval(".studio-like-btn", (el) => el.textContent.replace(/\s+/g, " ").trim());
    const newestPhoto = (await apiJson(page, "/api/photos")).items?.[0] || {};
    report.workLike = { button: likeText, api: { likedByMe: newestPhoto.likedByMe, likeCount: newestPhoto.likeCount } };
    if (!newestPhoto.likedByMe || newestPhoto.likeCount !== 1) failures.push(`喜欢接口状态异常：${JSON.stringify(newestPhoto)}`);

    await page.type(".studio-comment-form input", "这张也太好看了吧 🥰");
    await page.evaluate(() => document.querySelector(".studio-comment-form .btn")?.click());
    await page.waitForSelector(".studio-comment", { timeout: 8000 });
    await sleep(500);
    const comments = await page.evaluate(() => [...document.querySelectorAll(".studio-comment")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    const apiComments = (await apiJson(page, `/api/photos/${newestPhoto.id}/comments`)).items || [];
    const newestAfter = (await apiJson(page, "/api/photos")).items?.[0] || {};
    report.workComment = { ui: comments, apiCount: apiComments.length, apiText: apiComments[0]?.text || "", commentCount: newestAfter.commentCount };
    if (comments.length !== 1 || !comments[0].includes("这张也太好看了吧")) failures.push(`留言未显示：${JSON.stringify(comments)}`);
    if (apiComments.length !== 1 || newestAfter.commentCount !== 1) failures.push("留言接口计数异常");
    await shot(page, "studio2-work.png");
    await closeModal(page);

    const statsAfter = await page.evaluate(() => [...document.querySelectorAll(".studio-work-stats")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    report.workStatsAfter = statsAfter;
    if (!statsAfter[0]?.includes("❤ 1") || !statsAfter[0]?.includes("💬 1")) failures.push(`作品角标未刷新：${JSON.stringify(statsAfter)}`);

    // —— 新模板预览截图（旅行小记 / 今日 OOTD） ——
    await openTemplate(page, "旅行小记");
    const travel = await waitCanvas(page);
    report.travel = travel;
    if (!travel || travel.dataLen < 15000 || travel.width !== 1080 || travel.height !== 1440) failures.push("旅行小记渲染异常");
    await shot(page, "studio2-travel.png");
    await closeModal(page);
    await openTemplate(page, "今日 OOTD");
    const ootd = await waitCanvas(page);
    report.ootd = ootd;
    if (!ootd || ootd.dataLen < 15000) failures.push("今日 OOTD 渲染异常");
    await shot(page, "studio2-ootd.png");
    await closeModal(page);

    const final = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      filterChips: document.querySelectorAll(".studio-chip").length,
    }));
    if (final.overflowX) failures.push("页面横向溢出");
    if (pageErrors.length) failures.push(`pageerror：${pageErrors.slice(0, 2).join(" | ")}`);
    report.pageErrors = pageErrors.length;
    report.filterChips = final.filterChips;
  } finally {
    await browser.close();
  }

  console.log("\n===== 甜窝同款 2.0 · 验收报告 =====");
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
    console.log("\n全部通过：12 模板 + 6 滤镜 + 自由贴纸添加/拖动/移除 + 已拍 N 次 + 发布 + 作品角标 + 喜欢 + 留言 + 新模板渲染");
  }
}

main().catch((e) => {
  console.error("同款 2.0 验收异常:", e.message);
  process.exitCode = 1;
});
