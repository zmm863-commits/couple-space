// SPDX-License-Identifier: AGPL-3.0-only
// 真机验收：通过 adb forward 的 WebView DevTools 连接已安装的 Android APK，验证「双人小窝」登录页/顶栏、连接、同款工坊 Canvas、哄哄急救站入口
// 用法：adb -s <手机IP:端口> forward tcp:9223 localabstract:webview_devtools_remote_<pid> ; node scripts/verify-android-device.mjs
// 前置：服务端已 seed（小明/小红 test1234）；测试后请 reset-test-data
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = process.env.CDP_PORT || "9223";
const ADB = process.env.ADB_BIN || "/opt/android-sdk/platform-tools/adb";
const SERIAL = process.env.ADB_SERIAL || "192.168.3.7:36969";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const report = { shots: [] };
let seq = 0;

async function main() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const target = list.find((t) => t.type === "page" && /localhost|192\.168|couplespace|https?:\/\//.test(t.url || ""));
  if (!target) throw new Error("没有找到 WebView 调试页面：" + JSON.stringify(list.map((t) => t.url)));
  report.target = { title: target.title, url: target.url };
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const pending = new Map();
  const events = [];
  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression, awaitPromise = true) => {
    const res = await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "页面脚本异常");
    return res.result?.value;
  };
  const waitFor = async (expr, timeout = 12000, label = expr) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await evaluate(expr)) return true;
      } catch {
        /* 页面切换瞬间 */
      }
      await sleep(300);
    }
    failures.push(`等待超时：${label}`);
    return false;
  };
  // 真机截图用 adb screencap（真实屏幕合成，含硬件加速 Canvas；CDP captureScreenshot 在 WebView 上会把加速 Canvas 截成空白）
  const shot = async (name) => {
    const dest = path.join(SHOTS, name);
    execFileSync(ADB, ["-s", SERIAL, "shell", "screencap", "-p", "/sdcard/__cdp_shot.png"], { stdio: "ignore" });
    execFileSync(ADB, ["-s", SERIAL, "pull", "/sdcard/__cdp_shot.png", dest], { stdio: "ignore" });
    report.shots.push(name);
  };
  const click = (text, sel = "button") =>
    evaluate(`(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(sel)})];
      const el = els.find((e) => (e.textContent || "").includes(${JSON.stringify(text)}));
      if (!el) return false;
      el.click();
      return true;
    })()`);
  const setInput = (selector, value, index = 0) =>
    evaluate(`(() => {
      const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
      if (!el) return false;
      const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);

  try {
    await send("Runtime.enable");
    await send("Page.enable");
    await send("Log.enable");
    report.initial = await evaluate(`({ href: location.href, title: document.title, ready: document.readyState, w: innerWidth, h: innerHeight, dpr: devicePixelRatio })`);

    // 清掉本机旧登录态再刷新，确保从登录页开始（不依赖上次测试留下的 token）
    await evaluate(`localStorage.removeItem("couple_token"); location.reload(); true`);
    await sleep(1200);
    await waitFor(`Boolean(document.querySelector(".login-card"))`, 15000, "登录卡");
    await sleep(800);
    const loginTab = await evaluate(`(() => {
      const btns = [...document.querySelectorAll(".login-tabs button, button")].map((b) => b.textContent.trim());
      return btns.slice(0, 6);
    })()`);
    report.loginTabs = loginTab;
    const loginView = await evaluate(`({
      title: document.title,
      brand: document.querySelector(".login-brand, .login-card h1, .login-card")?.textContent?.replace(/\\s+/g, " ").trim().slice(0, 40) || "",
      hasOld: document.body.textContent.includes("双人窝"),
      qrVisible: Boolean(document.querySelector(".login-qr, .qr-card, canvas")),
      qrText: (document.querySelector(".login-qr, .qr-card")?.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 70),
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      nativeUA: /Android/i.test(navigator.userAgent),
      serverField: Boolean(document.querySelector(".login-server input")),
      serverBase: document.querySelector(".login-server input")?.value || "",
      legalLinks: [...document.querySelectorAll(".login-legal a")].map((a) => a.getAttribute("href")),
    })`);
    report.loginView = loginView;
    if (loginView.hasOld) failures.push("登录页仍有旧名「双人窝」");
    if (!loginView.title.startsWith("双人小窝")) failures.push(`页面标题异常：${loginView.title}`);
    if (loginView.overflowX) failures.push("真机登录页横向溢出");
    if (loginView.qrVisible) failures.push("原生 App 登录页仍显示指向 localhost 的扫码卡片");
    if (!loginView.serverField) failures.push("原生 App 登录页缺少「服务器地址」输入框");
    if (!/^https?:\/\//.test(loginView.serverBase || "")) failures.push(`原生 App 默认服务器地址异常：${loginView.serverBase}`);
    if (!(loginView.legalLinks || []).some((h) => String(h || "").includes("github.com/zmm863-commits/couple-space"))) failures.push("登录页缺少 AGPL 源代码链接");
    if (!(loginView.legalLinks || []).some((h) => String(h || "").endsWith("/LICENSE"))) failures.push("登录页缺少许可证链接");
    await shot("device-login.png");

    // 登录小明
    await evaluate(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "登录"); b?.click(); return Boolean(b); })()`);
    await sleep(400);
    await setInput('.login-form input[type="text"]', "小明");
    await setInput('.login-form input[type="password"]', "test1234");
    await evaluate(`document.querySelector('.login-form button[type="submit"]')?.click()`);
    const loggedIn = await waitFor(`Boolean(document.querySelector(".app .topbar"))`, 15000, "登录后顶栏");
    if (!loggedIn) {
      report.loginError = await evaluate(`document.body.textContent.replace(/\\s+/g, " ").slice(0, 260)`);
    }
    const wsOk = loggedIn ? await waitFor(`(document.querySelector(".pill")?.textContent || "").includes("已连接")`, 12000, "WS 已连接") : false;
    await sleep(700);
    if (loggedIn) {
      const home = await evaluate(`({
        title: document.title,
        brand: document.querySelector(".topbar .brand, .topbar")?.textContent?.replace(/\\s+/g, " ").trim().slice(0, 50) || "",
        pill: document.querySelector(".pill")?.textContent?.trim() || "",
        hasOld: document.body.textContent.includes("双人窝"),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        tabs: [...document.querySelectorAll(".tabs .tab")].map((t) => t.textContent.trim()),
      })`);
      report.home = home;
      if (!home.brand.includes("双人小窝")) failures.push("真机顶栏未显示「双人小窝」");
      if (home.hasOld) failures.push("登录后页面仍有旧名");
      if (!wsOk) failures.push("真机 WS 未显示「已连接」（检查手机到 NAS 的 WS 连接）");
      await shot("device-home.png");

      // 回忆 → 同款 → 双向奔赴 → Canvas 真机渲染
      await click("回忆", ".tabs .tab");
      await waitFor(`Boolean(document.querySelector(".memories-page"))`, 10000, "回忆页");
      await sleep(700);
      await click("同款", ".section-tab");
      await waitFor(`document.querySelectorAll(".studio-card").length === 12`, 10000, "同款模板卡 12 张");
      await sleep(500);
      const t0 = Date.now();
      await click("双向奔赴", ".studio-card");
      await waitFor(`Boolean(document.querySelector(".studio-preview canvas"))`, 8000, "同款编辑器");
      let canvasInfo = null;
      const t1 = Date.now();
      for (let i = 0; i < 40; i += 1) {
        canvasInfo = await evaluate(`(() => {
          const c = document.querySelector(".studio-preview canvas");
          if (!c) return null;
          try { const d = c.toDataURL("image/png"); return { w: c.width, h: c.height, len: d.length }; } catch (e) { return { error: String(e && e.message) }; }
        })()`);
        if (canvasInfo && !canvasInfo.error && canvasInfo.len > 500000) break;
        await sleep(300);
      }
      report.studio = { openMs: Date.now() - t0, renderMs: Date.now() - t1, canvas: canvasInfo };
      if (!canvasInfo || canvasInfo.error || canvasInfo.len < 500000) failures.push(`真机同款 Canvas 渲染异常：${JSON.stringify(canvasInfo)}`);
      // 同款 2.0 真机：胶片滤镜 + 自由贴纸
      const preFilterLen = canvasInfo.len;
      await evaluate(`(() => { [...document.querySelectorAll(".studio-chip")].find((x) => x.textContent.trim() === "胶片")?.click(); return true; })()`);
      await sleep(1000);
      const filmInfo = await evaluate(`(() => {
        const c = document.querySelector(".studio-preview canvas");
        if (!c) return null;
        try { return { w: c.width, h: c.height, len: c.toDataURL("image/png").length, filter: c.dataset.filter }; } catch (e) { return { error: String(e && e.message) }; }
      })()`);
      await evaluate(`document.querySelector(".studio-extra-add")?.click()`);
      await sleep(1000);
      const extraInfo = await evaluate(`(() => {
        const c = document.querySelector(".studio-preview canvas");
        const extras = JSON.parse(document.querySelector(".studio-controls")?.dataset.extras || "[]");
        return { count: extras.length, extras, len: c ? c.toDataURL("image/png").length : 0 };
      })()`);
      report.studio2 = {
        filmFilter: filmInfo?.filter,
        filmChanged: filmInfo?.len !== preFilterLen,
        extraCount: extraInfo.count,
        extras: extraInfo.extras,
        extraChanged: extraInfo.len !== filmInfo?.len,
        filterChips: await evaluate(`document.querySelectorAll(".studio-filter, .studio-filters .studio-chip").length`),
      };
      if (filmInfo?.filter !== "film" || filmInfo?.error || !report.studio2.filmChanged) failures.push(`真机胶片滤镜未生效：${JSON.stringify(filmInfo)}`);
      if (extraInfo.count !== 1 || !report.studio2.extraChanged) failures.push(`真机自由贴纸未生效：${JSON.stringify(extraInfo)}`);
      await shot("device-studio.png");
      // 发布一张同款作品（作品墙 +1）→ 后续作品小窗验证不依赖历史遗留数据
      const worksBefore = await evaluate(`document.querySelectorAll(".studio-work").length`);
      await evaluate(`document.querySelector(".studio-actions .btn.primary")?.click()`);
      await waitFor(`!document.querySelector(".studio-modal")`, 15000, "发布同款作品");
      await sleep(1300);
      report.studioPublish = { worksBefore, worksAfter: await evaluate(`document.querySelectorAll(".studio-work").length`) };
      if (report.studioPublish.worksAfter < 1) failures.push(`真机发布同款作品后作品墙仍为空：${JSON.stringify(report.studioPublish)}`);

      // 作品小窗（大图 + 喜欢 + 留言入口）
      await evaluate(`document.querySelector(".studio-works")?.scrollIntoView({ block: "center" })`);
      await sleep(500);
      await evaluate(`document.querySelector(".studio-work")?.click()`);
      await waitFor(`Boolean(document.querySelector(".studio-work-sheet"))`, 6000, "作品小窗");
      await sleep(700);
      const workInfo = await evaluate(`({
        title: document.querySelector(".studio-work-sheet .studio-sheet-head h3")?.textContent || "",
        like: document.querySelector(".studio-like-btn")?.textContent.replace(/\\s+/g, " ").trim() || "",
        hasCommentForm: Boolean(document.querySelector(".studio-comment-form input")),
        commentCount: document.querySelectorAll(".studio-comment").length,
      })`);
      report.work = workInfo;
      if (!workInfo.like.includes("喜欢") || !workInfo.hasCommentForm) failures.push(`真机作品小窗异常：${JSON.stringify(workInfo)}`);
      await shot("device-work.png");
      await evaluate(`document.querySelector(".studio-work-sheet .studio-close")?.click()`);
      await waitFor(`!document.querySelector(".studio-modal")`, 5000, "关闭作品小窗");

      // 视频同款（周期 015）：视频模板 3 张 → 心动卡点 → 本地生成视频 → 发布
      await evaluate(`(() => { [...document.querySelectorAll(".studio-mode")].find((x) => x.textContent.includes("视频同款"))?.click(); return true; })()`);
      await waitFor(`document.querySelectorAll(".vstudio-grid .vstudio-card").length === 3`, 8000, "视频模板 3 张");
      await evaluate(`(() => { [...document.querySelectorAll(".vstudio-card")].find((x) => x.textContent.includes("心动卡点"))?.click(); return true; })()`);
      await waitFor(`Boolean(document.querySelector(".vstudio-canvas-wrap canvas"))`, 8000, "视频编辑器");
      await sleep(1100);
      let videoStatic = null;
      for (let i = 0; i < 20; i += 1) {
        videoStatic = await evaluate(`(() => { const c = document.querySelector(".vstudio-canvas-wrap canvas"); if (!c) return null; try { return { w: c.width, h: c.height, len: c.toDataURL("image/png").length }; } catch (e) { return { error: String(e && e.message) }; } })()`);
        if (videoStatic && !videoStatic.error && videoStatic.len > 30000) break;
        await sleep(300);
      }
      report.videoStatic = videoStatic;
      const vt0 = Date.now();
      await evaluate(`document.querySelector(".vstudio-generate-btn")?.click()`);
      const gotResult = await waitFor(`Boolean(document.querySelector(".vstudio-result"))`, 45000, "生成视频结果");
      await sleep(1000);
      const vRes = await evaluate(`(() => { const v = document.querySelector(".vstudio-result-video"); return { hasResult: Boolean(document.querySelector(".vstudio-result")), title: document.querySelector(".vstudio-result-title")?.textContent || "", videoWidth: v?.videoWidth || 0, videoHeight: v?.videoHeight || 0, readyState: v?.readyState ?? -1, errText: document.querySelector(".vstudio-modal .form-error")?.textContent || "" }; })()`);
      report.videoResult = { ...vRes, ms: Date.now() - vt0, gotResult };
      if (!vRes.hasResult || vRes.videoWidth !== 720 || vRes.videoHeight !== 1280) failures.push(`真机视频生成异常：${JSON.stringify(report.videoResult)}`);
      await evaluate(`document.querySelector(".vstudio-result")?.scrollIntoView({ block: "center" })`);
      await sleep(600);
      await shot("device-video.png");
      if (vRes.hasResult) {
        const beforeCount = await evaluate(`(async () => { const t = localStorage.getItem("couple_token"); const r = await fetch("http://192.168.3.6:8088/api/photos", { headers: { Authorization: "Bearer " + t } }); return ((await r.json()).items || []).length; })()`);
        await evaluate(`document.querySelector(".vstudio-publish-btn")?.click()`);
        await waitFor(`!document.querySelector(".vstudio-modal")`, 30000, "发布视频后关闭");
        await sleep(1000);
        const pub = await evaluate(`(async () => { const t = localStorage.getItem("couple_token"); const r = await fetch("http://192.168.3.6:8088/api/photos", { headers: { Authorization: "Bearer " + t } }); const items = (await r.json()).items || []; return { count: items.length, first: { mediaType: items[0]?.mediaType, caption: items[0]?.caption || "", url: items[0]?.url || "" } }; })()`);
        report.videoPublish = { before: beforeCount, ...pub };
        if (pub.count !== beforeCount + 1 || pub.first.mediaType !== "video") failures.push(`真机视频发布异常：${JSON.stringify(report.videoPublish)}`);
      }

      // 聊天 → 哄哄急救站入口 → 写台阶卡
      await click("聊天", ".tabs .tab");
      await waitFor(`Boolean(document.querySelector(".soothe-banner"))`, 10000, "聊天页哄哄入口");
      await sleep(400);
      report.sootheBanner = await evaluate(`document.querySelector(".soothe-banner")?.textContent?.replace(/\\s+/g, " ").trim() || ""`);
      await evaluate(`document.querySelector(".soothe-banner")?.click()`);
      await waitFor(`Boolean(document.querySelector(".soothe-compose"))`, 8000, "哄哄写卡面板");
      await sleep(600);
      report.soothe = await evaluate(`({
        chips: document.querySelectorAll(".soothe-chip").length,
        textLen: document.querySelector(".soothe-compose textarea")?.value?.length || 0,
        hasPreview: Boolean(document.querySelector(".soothe-preview .soothe-paper")),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      })`);
      if (report.soothe.chips !== 18 || !report.soothe.textLen || !report.soothe.hasPreview) failures.push(`真机哄哄面板异常：${JSON.stringify(report.soothe)}`);
      await shot("device-soothe.png");
      await evaluate(`document.querySelector(".soothe-modal .studio-close")?.click()`);
      await sleep(400);

      // 回忆 → 周报（报纸预览 + 打印能力）
      await click("回忆", ".tabs .tab");
      await waitFor(`Boolean(document.querySelector(".memories-page"))`, 10000, "回忆页");
      await sleep(500);
      await evaluate(`[...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("周报"))?.click()`);
      await waitFor(`Boolean(document.querySelector(".weekly-paper"))`, 12000, "周报纸张");
      await sleep(800);
      report.weekly = await evaluate(`({
        title: document.querySelector(".weekly-masthead h1")?.textContent || "",
        tabs: [...document.querySelectorAll(".section-tab")].map((e) => e.textContent.trim()),
        hero: Boolean(document.querySelector(".weekly-hero img")?.naturalWidth),
        wall: document.querySelectorAll(".weekly-photo").length,
        numbers: document.querySelectorAll(".weekly-numbers div").length,
        diaries: document.querySelectorAll(".weekly-diary").length,
        picks: document.querySelectorAll(".weekly-pick-thumb").length,
        canPrint: typeof window.print === "function",
        overlayFixed: getComputedStyle(document.querySelector(".weekly-overlay")).position === "fixed",
        frameZoom: parseFloat(getComputedStyle(document.querySelector(".weekly-frame")).zoom),
        overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      })`);
      if (report.weekly.title !== "小窝周报" || !report.weekly.hero || report.weekly.numbers !== 6 || report.weekly.picks < 2 || !report.weekly.canPrint || !report.weekly.overlayFixed || report.weekly.overflowX) failures.push(`真机周报异常：${JSON.stringify(report.weekly)}`);
      await shot("device-weekly.png");
      await evaluate(`[...document.querySelectorAll(".weekly-toolbar button")].find((b) => b.textContent.includes("返回回忆"))?.click()`);
      await waitFor(`!document.querySelector(".weekly-overlay")`, 6000, "周报关回");
      await sleep(400);
    }
  } finally {
    const errs = events.filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Runtime.consoleAPICalled" && e.params.type === "error"));
    report.pageErrors = errs.length;
    report.errorSamples = errs.slice(0, 3).map((e) => JSON.stringify(e.params).slice(0, 220));
    ws.close();
  }

  console.log("\n===== 真机验收报告（双人小窝 APK / 192.168.3.7:36969） =====");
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
    console.log("\n真机全部通过：登录页/标题/顶栏新名 + WS 已连接 + 同款工坊（12 模板 / Canvas / 胶片滤镜 / 自由贴纸 / 作品小窗）+ 视频同款（本地生成 720×1280 / 发布）+ 哄哄入口与写卡面板 + 小窝周报（A4 报纸预览 / 打印能力）");
  }
}

main().catch((e) => {
  console.error("真机验收异常:", e.message);
  process.exitCode = 1;
});
