// SPDX-License-Identifier: AGPL-3.0-only
// 视频同款（周期 015）验收：视频模板广场 / 编辑器静态预览 / 配乐切换 / 预览播放 / MediaRecorder 生成视频 / 发布到相册与作品墙 / 作品小窗视频
// 前置：seed-demo（小明 test1234）；BASE 默认 http://192.168.3.6:8088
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

async function apiJson(page, url) {
  return page.evaluate(async (u) => {
    const t = localStorage.getItem("couple_token");
    const r = await fetch(u, { headers: { Authorization: `Bearer ${t}` } });
    return r.json();
  }, url);
}

async function canvasLen(page) {
  return page.evaluate(() => {
    const c = document.querySelector(".vstudio-canvas-wrap canvas");
    if (!c) return { missing: true };
    try {
      const d = c.toDataURL("image/png");
      return { width: c.width, height: c.height, len: d.length, phase: c.dataset.phase, music: c.dataset.music };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  });
}

async function waitCanvas(page, timeout = 12000, min = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const info = await canvasLen(page);
    if (info && !info.missing && !info.error && info.len > min) return info;
    await sleep(300);
  }
  return canvasLen(page);
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    headless: true,
    protocolTimeout: 90000,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--autoplay-policy=no-user-gesture-required", "--mute-audio"],
  });
  const pageErrors = [];
  const logs = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") logs.push(m.text().slice(0, 200));
    });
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
    await page.waitForSelector(".studio-modes", { timeout: 8000 });
    await sleep(600);
    const modes = await page.evaluate(() => [...document.querySelectorAll(".studio-mode")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    report.modes = modes;
    if (modes.length !== 2) failures.push(`同款模式切换数量 ${modes.length}`);

    // 进入视频同款
    await page.evaluate(() => {
      [...document.querySelectorAll(".studio-mode")].find((el) => el.textContent.includes("视频同款"))?.click();
    });
    await page.waitForSelector(".vstudio-grid .vstudio-card", { timeout: 8000 });
    await sleep(600);
    const grid = await page.evaluate(() => ({
      cards: [...document.querySelectorAll(".vstudio-card")].map((c) => c.textContent.replace(/\s+/g, " ").trim()),
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    report.grid = grid;
    if (grid.cards.length !== 3) failures.push(`视频模板卡 ${grid.cards.length}（应 3）`);
    if (grid.overflowX) failures.push("视频广场横向溢出");
    await page.evaluate(() => {
      const h = document.querySelector(".vstudio-hero");
      if (h) window.scrollTo(0, Math.max(0, h.getBoundingClientRect().top + window.scrollY - 64));
    });
    await sleep(350);
    await shot(page, "video-mall.png");

    // 打开 心动卡点
    await page.evaluate(() => {
      [...document.querySelectorAll(".vstudio-card")].find((c) => c.textContent.includes("心动卡点"))?.click();
    });
    await page.waitForSelector(".vstudio-modal .vstudio-canvas-wrap canvas", { timeout: 8000 });
    await sleep(800);
    const stat = await waitCanvas(page);
    report.static = stat;
    if (!stat || stat.width !== 720 || stat.height !== 1280 || stat.len < 8000) failures.push(`视频静态首帧异常：${JSON.stringify(stat)}`);
    const editor = await page.evaluate(() => ({
      slots: document.querySelectorAll(".vstudio-controls .studio-slot").length,
      filled: document.querySelectorAll(".vstudio-controls .studio-slot.filled").length,
      musicChips: document.querySelectorAll(".vstudio-music-chip").length,
      label: document.querySelector(".vstudio-controls .studio-field-label")?.textContent || "",
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    report.editor = editor;
    if (editor.slots !== 5 || editor.filled !== 5) failures.push(`照片槽 ${editor.filled}/${editor.slots}（应 5/5）`);
    if (editor.musicChips !== 3) failures.push(`配乐选项 ${editor.musicChips}`);
    await shot(page, "video-editor.png");

    // 切换配乐 + 换一张照片
    await page.evaluate(() => {
      [...document.querySelectorAll(".vstudio-music-chip")].find((c) => c.textContent.includes("八音盒"))?.click();
    });
    await sleep(300);
    let musicVal = (await canvasLen(page)).music;
    if (musicVal !== "musicbox") failures.push(`配乐切换未生效：${musicVal}`);
    await page.evaluate(() => {
      [...document.querySelectorAll(".vstudio-music-chip")].find((c) => c.textContent.includes("心动节拍"))?.click();
    });
    await page.evaluate(() => document.querySelector(".vstudio-controls .studio-slot")?.click());
    await page.waitForSelector(".vstudio-modal .studio-picker .studio-pick", { timeout: 5000 });
    await sleep(300);
    await page.evaluate(() => document.querySelector(".vstudio-modal .studio-pick")?.click());
    await sleep(500);

    // 预览 8 秒
    await page.evaluate(() => document.querySelector(".vstudio-play-btn")?.click());
    await page.waitForSelector(".vstudio-badge", { timeout: 4000 });
    const previewStart = Date.now();
    await page.waitForFunction(() => !document.querySelector(".vstudio-badge"), { timeout: 14000 }).catch(() => {});
    report.previewMs = Date.now() - previewStart;
    if (!(report.previewMs > 6000)) failures.push(`预览播放时长异常：${report.previewMs}ms`);

    // 生成视频
    await sleep(500);
    const t0 = Date.now();
    await page.evaluate(() => document.querySelector(".vstudio-generate-btn")?.click());
    await page.waitForFunction(() => document.querySelector(".vstudio-canvas-wrap canvas")?.dataset.phase === "rendering", { timeout: 5000 }).catch(() => {});
    await page.waitForSelector(".vstudio-result", { timeout: 30000 });
    report.generateMs = Date.now() - t0;
    await sleep(700);
    const vinfo = await page.evaluate(async () => {
      const v = document.querySelector(".vstudio-result-video");
      const title = document.querySelector(".vstudio-result-title")?.textContent || "";
      if (!v) return { title, noVideo: true };
      // 等元数据
      for (let i = 0; i < 20 && !(v.videoWidth > 0); i += 1) await new Promise((r) => setTimeout(r, 250));
      return {
        title,
        src: v.src.slice(0, 24),
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        duration: Number.isFinite(v.duration) ? Number(v.duration.toFixed(2)) : null,
        readyState: v.readyState,
        hasControls: v.controls,
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    report.result = vinfo;
    if (!vinfo || vinfo.noVideo) failures.push("生成后没有视频预览元素");
    else if (vinfo.videoWidth !== 720 || vinfo.videoHeight !== 1280) failures.push(`生成视频尺寸异常：${vinfo.videoWidth}x${vinfo.videoHeight}`);
    if (vinfo.overflowX) failures.push("结果层横向溢出");
    await page.evaluate(() => document.querySelector(".vstudio-result")?.scrollIntoView({ block: "center" }));
    await sleep(400);
    await shot(page, "video-done.png");

    // 发布到相册
    const beforePhotos = (await apiJson(page, "/api/photos")).items || [];
    await page.evaluate(() => document.querySelector(".vstudio-publish-btn")?.click());
    await page.waitForFunction(() => !document.querySelector(".vstudio-modal"), { timeout: 25000 });
    await sleep(900);
    const afterPhotos = (await apiJson(page, "/api/photos")).items || [];
    const vp = afterPhotos[0] || {};
    report.publish = {
      photos: [beforePhotos.length, afterPhotos.length],
      newest: { mediaType: vp.mediaType, caption: vp.caption, url: vp.url },
    };
    if (afterPhotos.length !== beforePhotos.length + 1) failures.push("发布后照片数未 +1");
    if (vp.mediaType !== "video") failures.push(`新作品不是视频：${vp.mediaType}`);
    if (!String(vp.caption || "").startsWith("#同款 视频·心动卡点")) failures.push(`视频 caption 异常：${vp.caption}`);
    if (!/\.(webm|mp4)$/.test(vp.url || "")) failures.push(`视频 url 异常：${vp.url}`);

    // 图片模式 → 作品墙视频 + 作品小窗视频
    await page.evaluate(() => {
      [...document.querySelectorAll(".studio-mode")].find((el) => el.textContent.includes("图片同款"))?.click();
    });
    await page.waitForSelector(".studio-grid .studio-card", { timeout: 8000 });
    await sleep(900);
    const wall = await page.evaluate(() => ({
      works: document.querySelectorAll(".studio-work").length,
      workVideos: document.querySelectorAll(".studio-work-video").length,
      firstStats: document.querySelector(".studio-work .studio-work-stats")?.textContent.replace(/\s+/g, " ").trim() || "",
    }));
    report.wall = wall;
    if (wall.workVideos < 1) failures.push("作品墙未显示视频作品");
    await page.evaluate(() => document.querySelector(".studio-works")?.scrollIntoView({ block: "center" }));
    await sleep(400);
    await page.evaluate(() => document.querySelector(".studio-work")?.click());
    await page.waitForSelector(".studio-work-sheet", { timeout: 6000 });
    await sleep(600);
    const work = await page.evaluate(() => ({
      hasVideo: Boolean(document.querySelector(".studio-work-photo video")),
      controls: Boolean(document.querySelector(".studio-work-photo video")?.controls),
      hasLike: Boolean(document.querySelector(".studio-like-btn")),
      title: document.querySelector(".studio-work-sheet .studio-sheet-head h3")?.textContent || "",
    }));
    report.work = work;
    if (!work.hasVideo || !work.controls) failures.push(`作品小窗没有可播放视频：${JSON.stringify(work)}`);
    await shot(page, "video-work.png");
    await page.evaluate(() => document.querySelector(".studio-work-sheet .studio-close")?.click());
    await page.waitForFunction(() => !document.querySelector(".studio-modal"), { timeout: 5000 });

    // 其余 2 个视频模板静态渲染
    await page.evaluate(() => {
      [...document.querySelectorAll(".studio-mode")].find((el) => el.textContent.includes("视频同款"))?.click();
    });
    await page.waitForSelector(".vstudio-grid .vstudio-card", { timeout: 8000 });
    for (const name of ["恋爱电影", "生日快乐"]) {
      await page.evaluate((n) => {
        [...document.querySelectorAll(".vstudio-card")].find((c) => c.textContent.includes(n))?.click();
      }, name);
      await page.waitForSelector(".vstudio-modal .vstudio-canvas-wrap canvas", { timeout: 8000 });
      await sleep(900);
      const info = await waitCanvas(page, 10000, 6000);
      report[`tpl_${name}`] = { width: info.width, height: info.height, len: info.len };
      if (!info || info.width !== 720 || info.height !== 1280 || info.len < 6000) failures.push(`视频模板「${name}」静态渲染异常：${JSON.stringify(info)}`);
      await page.evaluate(() => document.querySelector(".vstudio-modal .studio-close")?.click());
      await page.waitForFunction(() => !document.querySelector(".vstudio-modal"), { timeout: 5000 });
      await sleep(400);
    }

    const final = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
    if (final.overflowX) failures.push("页面横向溢出");
    if (pageErrors.length) failures.push(`pageerror：${pageErrors.slice(0, 2).join(" | ")}`);
    if (logs.length) report.consoleErrors = logs.slice(0, 3);
    report.pageErrors = pageErrors.length;
  } finally {
    await browser.close();
  }

  console.log("\n===== 视频同款 · 验收报告 =====");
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
    console.log("\n全部通过：视频模板广场(3) / 静态首帧 / 配乐切换 / 换照片 / 8 秒预览 / MediaRecorder 生成 720×1280 / 发布到相册(视频) / 作品墙与作品小窗视频 / 其余模板渲染");
  }
}

main().catch((e) => {
  console.error("视频同款验收异常:", e.message);
  process.exitCode = 1;
});
