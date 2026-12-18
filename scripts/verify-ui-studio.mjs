// SPDX-License-Identifier: AGPL-3.0-only
// 甜窝同款（Love Studio）验收：模板广场 → 选照片 → Canvas 实时预览 → 发布到相册 → 同款作品墙 → 8 模板渲染；手机 390×844 + 桌面 1440×900
// 前置：演示数据（scripts/seed-demo.mjs）；BASE 默认 http://192.168.3.6:8088
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://192.168.3.6:8088").replace(/\/$/, "");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { templates: {}, shots: [] };

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name) });
  report.shots.push(name);
}

async function canvasInfo(page) {
  return page.evaluate(() => {
    const c = document.querySelector(".studio-preview canvas");
    if (!c) return null;
    try {
      const d = c.toDataURL("image/png");
      return { width: c.width, height: c.height, dataLen: d.length, head: d.slice(0, 22) };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  });
}

async function waitCanvas(page, minLen = 15000, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const info = await canvasInfo(page);
    if (info && !info.error && info.dataLen >= minLen) return info;
    await sleep(350);
  }
  return canvasInfo(page);
}

async function openStudioSection(page) {
  await page.evaluate(() => {
    [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("同款"))?.click();
  });
  await page.waitForSelector(".studio .studio-grid", { timeout: 8000 });
  await sleep(500);
}

async function openTemplate(page, name) {
  await page.evaluate((n) => {
    [...document.querySelectorAll(".studio-card")].find((el) => el.textContent.includes(n))?.click();
  }, name);
  await page.waitForSelector(".studio-modal .studio-preview canvas", { timeout: 6000 });
  await sleep(700);
}

async function closeModal(page) {
  await page.evaluate(() => document.querySelector(".studio-close")?.click());
  await page.waitForFunction(() => !document.querySelector(".studio-modal"), { timeout: 5000 });
  await sleep(300);
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    headless: true,
    protocolTimeout: 60000,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => {
      pageErrors.push(e.message);
      console.log("[pageerror]", e.message);
    });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".login-card", { timeout: 12000 });
    await page.type('.login-form input[type="text"]', "小明");
    await page.type('.login-form input[type="password"]', "test1234");
    await page.click('.login-form button[type="submit"]');
    await page.waitForSelector(".app .topbar", { timeout: 12000 });
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 });
    await sleep(700);

    // 回忆 → 同款
    await page.evaluate(() => {
      [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click();
    });
    await page.waitForSelector(".memories-page", { timeout: 8000 });
    await sleep(800);
    await openStudioSection(page);
    const square = await page.evaluate(() => ({
      cards: document.querySelectorAll(".studio-card").length,
      tags: document.querySelectorAll(".studio-tag").length,
      works: document.querySelectorAll(".studio-work").length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      hero: document.querySelector(".studio-hero h2")?.textContent?.replace(/\s+/g, " ").trim(),
      cardNames: [...document.querySelectorAll(".studio-card-body strong")].map((e) => e.textContent),
    }));
    report.square = square;
    if (square.cards !== 12) failures.push(`模板卡数量 ${square.cards}（应 12）`);
    if (square.tags < 13) failures.push(`分类 chips 数量 ${square.tags}`);
    if (square.overflowX) failures.push("studio 页面横向溢出");
    await page.evaluate(() => {
      const hero = document.querySelector(".studio-hero");
      if (hero) window.scrollTo(0, Math.max(0, hero.getBoundingClientRect().top + window.scrollY - 60));
    });
    await sleep(350);
    await shot(page, "studio-square.png");

    // 打开「双向奔赴」：自动填入照片 + 实时预览
    const photosBefore = await page.evaluate(async () => {
      const t = localStorage.getItem("couple_token");
      const r = await fetch("/api/photos", { headers: { Authorization: `Bearer ${t}` } });
      const d = await r.json();
      return { total: (d.items || []).length, firstCaption: (d.items || [])[0]?.caption || "" };
    });
    report.photosBefore = photosBefore;
    await openTemplate(page, "双向奔赴");
    const info1 = await waitCanvas(page);
    report.duo = info1;
    if (!info1 || info1.error || info1.dataLen < 15000) failures.push(`双向奔赴 Canvas 渲染失败: ${JSON.stringify(info1)}`);
    else if (info1.width !== 1080 || info1.height !== 1440) failures.push(`双向奔赴尺寸 ${info1.width}x${info1.height}`);
    await shot(page, "studio-editor.png");

    // 改情话 → 画布应变化
    const quoteSel = ".studio-controls .studio-field input[type='text']";
    await page.evaluate((sel) => {
      const inputs = [...document.querySelectorAll(sel)];
      const el = inputs[1];
      if (!el) return;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(el, "今天是超级想你的第 943 天");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, quoteSel);
    await sleep(800);
    const info2 = await canvasInfo(page);
    report.duoAfterEdit = info2;
    if (info2 && info1 && info2.dataLen === info1.dataLen) failures.push("修改情话后画布未变化");

    // 点第二张槽位 → 从相册选（选最后一张）
    await page.evaluate(() => {
      [...document.querySelectorAll(".studio-slot")][1]?.click();
    });
    await page.waitForSelector(".studio-picker", { timeout: 5000 });
    await sleep(400);
    await shot(page, "studio-picker.png");
    const picks = await page.evaluate(() => document.querySelectorAll(".studio-pick").length);
    if (picks < 2) failures.push(`相册选图数量 ${picks}`);
    await page.evaluate(() => {
      const list = [...document.querySelectorAll(".studio-pick")];
      list[list.length - 1]?.click();
    });
    await sleep(800);
    if (await page.$(".studio-picker")) failures.push("选完照片后选图面板未关闭");

    // 发布到相册
    await page.evaluate(() => document.querySelector(".studio-actions .btn.primary")?.click());
    let published = false;
    for (let i = 0; i < 60; i += 1) {
      await sleep(300);
      if (!(await page.$(".studio-modal"))) {
        published = true;
        break;
      }
      const errText = await page.evaluate(() => document.querySelector(".studio-modal .form-error")?.textContent?.trim() || "");
      if (errText) {
        failures.push(`发布失败：${errText}`);
        break;
      }
    }
    if (!published) failures.push("发布后弹窗未关闭（发布未成功）");
    await sleep(900);
    const after = await page.evaluate(async () => {
      const t = localStorage.getItem("couple_token");
      const r = await fetch("/api/photos", { headers: { Authorization: `Bearer ${t}` } });
      const d = await r.json();
      return {
        total: (d.items || []).length,
        newest: (d.items || [])[0]?.caption || "",
        newestUrl: (d.items || [])[0]?.url || "",
        works: document.querySelectorAll(".studio-work").length,
      };
    });
    report.afterPublish = after;
    if (after.total !== photosBefore.total + 1) failures.push(`发布后照片数 ${after.total}（应 ${photosBefore.total + 1}）`);
    if (!after.newest.startsWith("#同款")) failures.push(`新照片 caption 异常: ${after.newest}`);
    if (after.works < 1) failures.push("作品墙未出现同款作品");
    await page.evaluate(() => {
      document.querySelector(".studio-works")?.scrollIntoView({ block: "center" });
    });
    await sleep(400);
    await shot(page, "studio-works.png");

    // 回到相册看新作品
    await page.evaluate(() => {
      [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("相册"))?.click();
    });
    await page.waitForSelector(".photo-card", { timeout: 8000 });
    await sleep(3600);
    await page.evaluate(() => {
      const grid = document.querySelector(".photo-grid");
      if (grid) window.scrollTo(0, Math.max(0, grid.getBoundingClientRect().top + window.scrollY - 64));
    });
    await sleep(700);
    const album = await page.evaluate(() => ({
      cards: document.querySelectorAll(".photo-card").length,
      firstCardText: document.querySelector(".photo-card")?.textContent?.slice(0, 40) || "",
    }));
    report.albumAfter = album;
    if (album.cards !== photosBefore.total + 1) failures.push(`相册卡片数 ${album.cards}（应 ${photosBefore.total + 1}）`);
    await shot(page, "studio-in-album.png");

    // 8 个模板全部渲染（含尺寸）
    await openStudioSection(page);
    const names = ["双向奔赴", "蝴蝶结拍立得", "甜妹大头贴", "恋爱胶卷", "情头配对", "心动壁纸", "纪念日信笺", "九宫格甜妹", "旅行小记", "今日 OOTD", "生日小卡", "手账便签"];
    for (const name of names) {
      await openTemplate(page, name);
      const info = await waitCanvas(page, 12000, 10000);
      report.templates[name] = info && { width: info.width, height: info.height, dataLen: info.dataLen, error: info.error };
      if (!info || info.error || info.dataLen < 12000) failures.push(`模板「${name}」Canvas 失败: ${JSON.stringify(info)}`);
      if (name === "心动壁纸") await shot(page, "studio-wallpaper.png");
      if (name === "情头配对") await shot(page, "studio-avatar.png");
      if (name === "甜妹大头贴") await shot(page, "studio-purikura.png");
      await closeModal(page);
    }

    // 页面错误 / 横向溢出
    const finalCheck = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      pageErrors: 0,
    }));
    if (pageErrors.length) failures.push(`pageerror ${pageErrors.length} 条：${pageErrors.slice(0, 2).join(" | ")}`);
    if (finalCheck.overflowX) failures.push("最终页面横向溢出");

    // 桌面 1440×900
    const desktop = await browser.newPage();
    await desktop.setViewport({ width: 1440, height: 900 });
    await desktop.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await desktop.waitForSelector(".app .topbar", { timeout: 12000 });
    await sleep(1200);
    await desktop.evaluate(() => {
      [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click();
    });
    await desktop.waitForSelector(".memories-page", { timeout: 8000 });
    await sleep(700);
    await openStudioSection(desktop);
    const dInfo = await desktop.evaluate(() => ({
      cards: document.querySelectorAll(".studio-card").length,
      gridCols: getComputedStyle(document.querySelector(".studio-grid")).gridTemplateColumns.split(" ").length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.desktop = dInfo;
    if (dInfo.cards !== 12) failures.push("桌面模板卡数量异常");
    if (dInfo.overflowX) failures.push("桌面横向溢出");
    await desktop.screenshot({ path: path.join(SHOTS, "studio-desktop.png") });
    report.shots.push("studio-desktop.png");
  } finally {
    await browser.close();
  }

  console.log("\n===== 甜窝同款 · 验收报告 =====");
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
    console.log("\n全部通过：模板广场/编辑器预览/选图/发布到相册/作品墙/8 模板渲染/手机+桌面布局");
  }
}

main().catch((e) => {
  console.error("同款验收异常:", e.message);
  process.exitCode = 1;
});
