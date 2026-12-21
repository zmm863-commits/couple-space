// SPDX-License-Identifier: AGPL-3.0-only
// 流畅度基准测试（周期 019）：一起看同步/卡顿、主线程开销、聊天发送延迟、首屏 JS 体积。
// 前置：seed-demo（小明/小红 test1234）；本地后端 http://127.0.0.1:3100（scripts/run-local-dev.sh）。
// 用法：node scripts/test-smoothness.mjs [--out docs/流畅度报告.json] [--latency 120] [--mbps 2.5]
// 说明：对跟随端（小红）注入 CDP 网络延迟/限速模拟异地网络；采样双端 currentTime 偏差、seeking/waiting 次数、
// 主线程 Script/Layout/Style 时间；聊天延迟 = 点击发送 → 自己页面出现消息文字的时间。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const BASE = (arg("--base", process.env.TEST_BASE || "http://127.0.0.1:3100")).replace(/\/$/, "");
const OUT = path.resolve(ROOT, arg("--out", "docs/流畅度报告.json"));
const LATENCY = Number(arg("--latency", "120"));
const MBPS = Number(arg("--mbps", "2.5"));
const WS_LATENCY = Number(arg("--ws-latency", "0")); // 跟随端 WebSocket 单向延迟（上行/下行各 ms，0=不注入）
const PASSWORD = process.env.TEST_PASSWORD || "test1234";
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {
  base: BASE,
  startedAt: new Date().toISOString(),
  conditions: { followerLatencyMs: LATENCY, followerDownloadMbps: MBPS, followerWsLatencyMs: WS_LATENCY },
  metrics: {},
  samples: [],
  chat: {},
  consoleErrors: [],
};

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 15000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.evaluate(() => document.querySelector('.login-form button[type="submit"]')?.click());
  await page.waitForSelector(".app .topbar", { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 15000 });
  await sleep(400);
}

async function clickTab(page, text) {
  await page.evaluate((t) => {
    [...document.querySelectorAll(".tabs .tab")].find((e) => e.textContent.includes(t))?.click();
  }, text);
  await sleep(350);
}

async function videoState(page) {
  return page.evaluate(() => {
    const v = document.querySelector(".stage video, .stage audio");
    if (!v) return null;
    let ahead = 0;
    try {
      for (let i = 0; i < v.buffered.length; i += 1) {
        if (v.buffered.start(i) <= v.currentTime + 0.25 && v.buffered.end(i) >= v.currentTime) {
          ahead = v.buffered.end(i) - v.currentTime;
          break;
        }
      }
    } catch {
      /* 忽略 */
    }
    return {
      t: Number(v.currentTime.toFixed(3)),
      paused: v.paused,
      readyState: v.readyState,
      rate: Number(v.playbackRate.toFixed(3)),
      bufferedAhead: Number(ahead.toFixed(2)),
      seeks: window.__seekCount || 0,
      waits: window.__waitCount || 0,
    };
  });
}

async function perfMetrics(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}
function diffPerf(a, b, keys) {
  const out = {};
  for (const k of keys) out[k] = Number(((b[k] || 0) - (a[k] || 0)).toFixed(4));
  return out;
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  protocolTimeout: 180000,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--window-size=1280,800"],
});
const ctxA = await browser.createBrowserContext();
const ctxB = await browser.createBrowserContext();
try {
  // ---------- 1) 首屏（登录页）静态资源与 FCP ----------
  {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.setCacheEnabled(false);
    await p.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
    await p.waitForSelector(".login-card", { timeout: 15000 });
    await sleep(500);
    const info = await p.evaluate(() => {
      const res = performance.getEntriesByType("resource");
      const js = res.filter((r) => /\.js(\?|$)/.test(r.name));
      const css = res.filter((r) => /\.css(\?|$)/.test(r.name));
      const paint = performance.getEntriesByType("paint");
      const fcp = paint.find((x) => x.name === "first-contentful-paint");
      const nav = performance.getEntriesByType("navigation")[0];
      return {
        jsBytes: js.reduce((s, r) => s + (r.encodedBodySize || r.transferSize || 0), 0),
        jsDecodedBytes: js.reduce((s, r) => s + (r.decodedBodySize || 0), 0),
        jsFiles: js.map((r) => r.name.replace(location.origin, "").split("/").pop()),
        cssBytes: css.reduce((s, r) => s + (r.encodedBodySize || r.transferSize || 0), 0),
        fcpMs: fcp ? Math.round(fcp.startTime) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      };
    });
    report.metrics.loginPage = info;
    await ctx.close();
  }

  // ---------- 2) 双端登录 ----------
  const host = await ctxA.newPage();
  const follower = await ctxB.newPage();
  await host.setViewport({ width: 1280, height: 800 });
  await follower.setViewport({ width: 1280, height: 800 });
  if (WS_LATENCY > 0) {
    await follower.evaluateOnNewDocument((lat) => {
      const Native = window.WebSocket;
      const up = Math.round(lat / 2);
      class LatencyWS {
        constructor(url, protocols) {
          this._ws = protocols ? new Native(url, protocols) : new Native(url);
          this.onopen = null;
          this.onmessage = null;
          this.onclose = null;
          this.onerror = null;
          this._ws.onopen = (e) => this.onopen && this.onopen(e);
          this._ws.onclose = (e) => this.onclose && this.onclose(e);
          this._ws.onerror = (e) => this.onerror && this.onerror(e);
          this._ws.onmessage = (e) => {
            const data = e.data;
            setTimeout(() => this.onmessage && this.onmessage({ data }), lat);
          };
        }
        get readyState() {
          return this._ws.readyState;
        }
        send(data) {
          setTimeout(() => {
            try {
              this._ws.send(data);
            } catch {
              /* 忽略 */
            }
          }, up);
        }
        close() {
          this._ws.close();
        }
      }
      for (const [k, v] of [["CONNECTING", 0], ["OPEN", 1], ["CLOSING", 2], ["CLOSED", 3]]) {
        Object.defineProperty(LatencyWS, k, { get: () => v });
      }
      window.WebSocket = LatencyWS;
    }, WS_LATENCY);
  }
  const errors = [];
  for (const [label, pg] of [["host", host], ["follower", follower]]) {
    pg.on("pageerror", (e) => errors.push(`${label}:${e.message}`));
    pg.on("console", (m) => {
      if (m.type() === "error" && !/favicon/.test(m.text())) errors.push(`${label}:console:${m.text().slice(0, 120)}`);
    });
  }
  await login(host, "小明");
  await login(follower, "小红");

  // 跟随端网络模拟（延迟 + 限速）
  const fcdp = await follower.createCDPSession();
  const hcdp = await host.createCDPSession();
  await fcdp.send("Network.enable");
  await fcdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: LATENCY,
    downloadThroughput: Math.round((MBPS * 1024 * 1024) / 8),
    uploadThroughput: Math.round((1 * 1024 * 1024) / 8),
  });

  // 计数 seeking / waiting（两端）
  for (const pg of [host, follower]) {
    await pg.evaluate(() => {
      window.__seekCount = 0;
      window.__waitCount = 0;
      const v = document.querySelector("video, audio");
      if (v) {
        v.addEventListener("seeking", () => {
          window.__seekCount += 1;
        });
        v.addEventListener("waiting", () => {
          window.__waitCount += 1;
        });
      }
    });
  }

  // ---------- 3) 一起看：房主选片播放 → 双端就绪 → 稳态采样 ----------
  await clickTab(host, "一起看");
  await host.waitForFunction(() => document.querySelectorAll(".media-item").length > 0, { timeout: 10000 });
  // 归一化：如果房间还停留着上次的播放态，先由房主暂停
  for (let i = 0; i < 10; i += 1) {
    const btn = await host.evaluate(() => document.querySelector(".controls .btn.primary")?.textContent?.trim() || "");
    if (btn.includes("暂停")) {
      await host.evaluate(() => document.querySelector(".controls .btn.primary")?.click());
      await sleep(450);
    } else break;
  }
  await sleep(300);
  await host.evaluate(() => document.querySelector(".media-item")?.click());
  await host.waitForSelector(".stage video", { timeout: 8000 });
  await host.waitForSelector(".controls .btn.primary", { timeout: 8000 });
  await sleep(500);
  // 选片后按钮应为「▶ 播放」；若不是，点一下回到暂停态
  const btnAfterPick = await host.evaluate(() => document.querySelector(".controls .btn.primary")?.textContent?.trim() || "");
  if (btnAfterPick.includes("暂停")) {
    await host.evaluate(() => document.querySelector(".controls .btn.primary")?.click());
    await sleep(500);
  }
  // 跟随端加载视频元素 & 重新绑定计数（元素可能因选片才挂载）
  await follower.waitForSelector(".stage video", { timeout: 12000 }).catch(() => {});
  for (const pg of [host, follower]) {
    await pg.evaluate(() => {
      window.__seekCount = 0;
      window.__waitCount = 0;
      document.querySelectorAll("video").forEach((v) => {
        if (v.dataset.perfBound) return;
        v.dataset.perfBound = "1";
        v.addEventListener("seeking", () => {
          window.__seekCount += 1;
        });
        v.addEventListener("waiting", () => {
          window.__waitCount += 1;
        });
      });
    });
  }
  await hcdp.send("Performance.enable");
  const perfA0 = await perfMetrics(hcdp);
  const clickT0 = Date.now();
  await host.evaluate(() => document.querySelector(".controls .btn.primary")?.click());
  // 等两端都在播放
  let bothPlayingMs = null;
  for (let i = 0; i < 80; i += 1) {
    const [a, b] = await Promise.all([videoState(host), videoState(follower)]);
    if (a && b && !a.paused && !b.paused && a.t > 0.3 && b.t > 0.3) {
      bothPlayingMs = Date.now() - clickT0;
      break;
    }
    await sleep(150);
  }
  report.metrics.timeToBothPlayingMs = bothPlayingMs;

  // 稳态采样 12 秒（每 500ms）
  const steadyStart = Date.now();
  const drifts = [];
  while (Date.now() - steadyStart < 12000) {
    const [a, b] = await Promise.all([videoState(host), videoState(follower)]);
    if (a && b) {
      const drift = Number((a.t - b.t).toFixed(3));
      report.samples.push({
        ms: Date.now() - steadyStart,
        driftMs: Math.round(drift * 1000),
        hostPaused: a.paused,
        followerPaused: b.paused,
        followerReadyState: b.readyState,
        followerRate: b.rate,
        followerBufferedAhead: b.bufferedAhead,
        hostSeeks: a.seeks,
        followerSeeks: b.seeks,
        hostWaits: a.waits,
        followerWaits: b.waits,
      });
      if (!a.paused && !b.paused && Date.now() - steadyStart > 1500) drifts.push(Math.abs(drift));
    }
    await sleep(430);
  }
  const perfB = await perfMetrics(hcdp);
  const lastSample = report.samples[report.samples.length - 1] || {};
  report.metrics.sync = {
    samples: report.samples.length,
    meanAbsDriftMs: drifts.length ? Math.round((drifts.reduce((s, x) => s + x, 0) / drifts.length) * 1000) : null,
    maxAbsDriftMs: drifts.length ? Math.round(Math.max(...drifts) * 1000) : null,
    windowsOver500ms: drifts.filter((x) => x > 0.5).length,
    windowsOver1000ms: drifts.filter((x) => x > 1.0).length,
    hostPausedSamples: report.samples.filter((s) => s.hostPaused).length,
    followerPausedSamples: report.samples.filter((s) => s.followerPaused).length,
    followerSeeks: lastSample.followerSeeks || 0,
    hostSeeks: lastSample.hostSeeks || 0,
    followerWaits: lastSample.followerWaits || 0,
    hostWaits: lastSample.hostWaits || 0,
    finalDriftMs: lastSample.driftMs ?? null,
    followerBufferedAheadMin: Math.min(...report.samples.map((s) => s.followerBufferedAhead ?? 0)),
  };
  report.metrics.hostMainThread = diffPerf(perfA0, perfB, [
    "TaskDuration",
    "ScriptDuration",
    "LayoutDuration",
    "RecalcStyleDuration",
    "LayoutCount",
    "RecalcStyleCount",
    "JSHeapUsedSize",
  ]);

  // ---------- 4) 聊天发送延迟（跟随端，带网络延迟） ----------
  // 收尾：由房主用房间命令暂停（保持房间状态干净，供下次运行归一化）
  const btnEnd = await host.evaluate(() => document.querySelector(".controls .btn.primary")?.textContent?.trim() || "");
  if (btnEnd.includes("暂停")) {
    await host.evaluate(() => document.querySelector(".controls .btn.primary")?.click());
    await sleep(500);
  }
  await clickTab(follower, "聊天");
  await follower.waitForSelector(".chat-input-bar textarea", { timeout: 8000 });
  const chatText = `流畅度测试-${Date.now()}`;
  const chatStart = await follower.evaluate((txt) => {
    const el = document.querySelector(".chat-input-bar textarea");
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(el, txt);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return new Promise((resolve) => setTimeout(() => {
      window.__chatT0 = performance.now();
      document.querySelector(".chat-input-bar .btn.primary")?.click();
      resolve(window.__chatT0);
    }, 60));
  }, chatText);
  let visibleMs = null;
  for (let i = 0; i < 120; i += 1) {
    const ok = await follower.evaluate((txt) => [...document.querySelectorAll(".chat-text")].some((e) => e.textContent.includes(txt)), chatText);
    if (ok) {
      visibleMs = await follower.evaluate((t0) => Math.round(performance.now() - t0), chatStart);
      break;
    }
    await sleep(25);
  }
  await sleep(1800);
  const chatFinal = await follower.evaluate((txt) => ({
    count: [...document.querySelectorAll(".chat-text")].filter((e) => e.textContent.includes(txt)).length,
    pendingRows: document.querySelectorAll(".chat-row.pending, .chat-row.failed").length,
    text: txt,
  }), chatText);
  report.chat = { text: chatText, visibleMs, ...chatFinal };
  report.metrics.chatSendVisibleMs = visibleMs;
  report.metrics.chatFinalCount = chatFinal.count;
  report.metrics.chatPendingRows = chatFinal.pendingRows;

  if (errors.length) report.consoleErrors = errors.slice(0, 10);
  report.finishedAt = new Date().toISOString();
} finally {
  await browser.close();
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log("===== 流畅度基准 =====");
console.log("首屏:", JSON.stringify(report.metrics.loginPage));
console.log("双端就绪(ms):", report.metrics.timeToBothPlayingMs);
console.log("同步:", JSON.stringify(report.metrics.sync));
console.log("主线程(10s 播放期间):", JSON.stringify(report.metrics.hostMainThread));
console.log("聊天发送可见(ms):", report.metrics.chatSendVisibleMs, "最终消息数:", report.metrics.chatFinalCount, "pending:", report.metrics.chatPendingRows);
if (report.consoleErrors.length) { console.log("console errors:", report.consoleErrors.slice(0, 3)); process.exitCode = 1; }
console.log("报告已写入:", OUT);
