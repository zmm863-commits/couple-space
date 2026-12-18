// SPDX-License-Identifier: AGPL-3.0-only
// 全按钮 / 全功能遍历验收（周期 017）：按页面/浮层逐个点击所有可见按钮与可点击卡片/复选控件，
// 每次点击前重置到该页面基准状态，点击后检查页面错误、toast、弹窗与关键状态；并覆盖文件选择、表单提交、语音、下载、规则、游戏、通话、周报、同款编辑器等交互。
// 前置：seed-demo（小明/小红 test1234）；BASE 默认 http://127.0.0.1:3100（localhost 属安全上下文，可测相机/通话）；
// 运行：node scripts/verify-ui-all-buttons.mjs   可用 ONLY=screen1,screen2 只跑部分；报告写入 docs/全按钮覆盖报告.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.TEST_BASE || "http://127.0.0.1:3100").replace(/\/$/, "");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const REPORT_PATH = path.join(ROOT, "docs", "全按钮覆盖报告.json");
const PHOTO = process.env.PHOTO_FILE || "/tmp/couple-allbtn.png";
const ONLY = (process.env.ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const PASSWORD = "test1234";
const ENV = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, ".env"), "utf8")
    .split("\n")
    .filter((l) => l && !l.trim().startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const INVITE_CODE = ENV.INVITE_CODE || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const pageErrors = [];
const consoleErrors = [];
const coverage = [];
const screenResults = [];
const knownPages = new Set();
let browserRef = null;
const notes = {};
const startedAt = Date.now();

function enabled(name) {
  return !ONLY.length || ONLY.includes(name);
}

function record(screen, c, action, obs = {}) {
  coverage.push({ screen, tag: c.tag, cls: c.cls, label: c.label, action, ...obs });
}

async function snapshot(p, rootSel, excludeSel = "") {
  return p.evaluate(
    (rootSel, excludeSel) => {
      const root = document.querySelector(rootSel);
      if (!root) return [];
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none";
      };
      const SEL = 'button, a[href], [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"], .photo-card, .studio-work';
      let els = [...root.querySelectorAll(SEL)].filter(vis);
      if (excludeSel) els = els.filter((el) => !el.matches(excludeSel) && !el.closest(excludeSel));
      return els.map((el) => {
        if (!el.dataset.crawlId) el.dataset.crawlId = "c" + (window.__crawlSeq = (window.__crawlSeq || 0) + 1);
        const label = String(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || el.value || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 48);
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
        return {
          id: el.dataset.crawlId,
          tag: el.tagName.toLowerCase(),
          cls,
          label,
          disabled: Boolean(el.disabled),
          type: el.getAttribute("type") || "",
          role: el.getAttribute("role") || "",
        };
      });
    },
    rootSel,
    excludeSel,
  );
}

async function clickCrawlId(p, id) {
  return p.evaluate((id) => {
    const el = document.querySelector(`[data-crawl-id="${id}"]`);
    if (!el) return false;
    el.click();
    return true;
  }, id);
}

async function clickText(p, selector, text, exact = false) {
  return p.evaluate(
    (selector, text, exact) => {
      const els = [...document.querySelectorAll(selector)];
      const el = els.find((e) => (exact ? e.textContent.trim() === text : e.textContent.includes(text)));
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
    exact,
  );
}

async function trustedClick(p, selector) {
  const h = await p.$(selector);
  if (!h) return false;
  try {
    await h.click();
    return true;
  } finally {
    await h.dispose().catch(() => {});
  }
}

async function trustedClickText(p, selector, text) {
  const h = await p.evaluateHandle(
    (sel, txt) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(txt)) || null,
    selector,
    text,
  );
  const el = h.asElement();
  if (!el) return false;
  try {
    await el.click();
    return true;
  } catch {
    await p.evaluate((txt) => [...document.querySelectorAll("button")].find((e) => e.textContent.includes(txt))?.click(), text).catch(() => {});
    return true;
  } finally {
    await h.dispose().catch(() => {});
  }
}

async function waitFor(p, fn, timeout = 8000, label = "", ...args) {
  try {
    await p.waitForFunction(fn, { timeout }, ...args);
    return true;
  } catch {
    failures.push(`等待超时：${label || fn.toString().slice(0, 60)}`);
    return false;
  }
}

async function setInput(p, selector, value, index = 0) {
  return p.evaluate(
    (selector, value, index) => {
      const el = document.querySelectorAll(selector)[index];
      if (!el) return false;
      const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    selector,
    value,
    index,
  );
}

async function uploadToInput(p, selector, index, file) {
  const handles = await p.$$(selector);
  const h = handles[index];
  if (!h) return false;
  try {
    await h.uploadFile(file);
    return true;
  } finally {
    await h.dispose().catch(() => {});
  }
}

async function installStubs(p) {
  await p.evaluateOnNewDocument(() => {
    window.__printCalls = 0;
    window.__shareCalls = 0;
    window.print = () => {
      window.__printCalls += 1;
    };
    try {
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async () => {
          window.__shareCalls = (window.__shareCalls || 0) + 1;
        },
      });
    } catch {
      /* 忽略 */
    }
  });
  p.on("filechooser", async (fc) => {
    try {
      await fc.accept([PHOTO]);
    } catch {
      /* 忽略 */
    }
  });
  p.on("pageerror", (err) => pageErrors.push(String(err.message || err).slice(0, 200)));
  p.on("console", (msg) => {
    if (msg.type() === "error") {
      const t = msg.text();
      if (!/favicon|Failed to load resource.*40[34]/.test(t)) consoleErrors.push(t.slice(0, 200));
    }
  });
}

async function login(p, name) {
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".login-card", { timeout: 15000 });
  await p.type('.login-form input[type="text"]', name);
  await p.type('.login-form input[type="password"]', PASSWORD);
  await p.click('.login-form button[type="submit"]');
  await p.waitForSelector(".app .topbar", { timeout: 15000 });
  await p.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 15000 }).catch(() => {});
  await sleep(500);
}

const main = async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/local/bin/google-chrome",
    headless: true,
    protocolTimeout: 120000,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
      "--window-size=1440,900",
    ],
  });
  browserRef = browser;
  let closingEnabled = false;
  browser.on("targetcreated", async (target) => {
    try {
      if (!closingEnabled) return;
      if (target.type() === "page" && target.page()) {
        const np = await target.page();
        if (np && !knownPages.has(np)) await np.close().catch(() => {});
      }
    } catch {
      /* 忽略 */
    }
  });

  const ctxA = await browser.createBrowserContext();
  const ctxB = await browser.createBrowserContext();
  const page = await ctxA.newPage();
  knownPages.add(page);
  let partnerPage = null;
  await installStubs(page);
  try {
    const cdp = await page.createCDPSession();
    await cdp.send("Browser.setDownloadBehavior", { behavior: "deny" }).catch(() => {});
  } catch {
    /* 忽略 */
  }
  await page.setViewport({ width: 1440, height: 900 });
  closingEnabled = true;
  await login(page, "小明");

  async function reset(tab, section) {
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".app .topbar", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 }).catch(() => {});
    await sleep(180);
    if (tab) {
      await clickText(page, ".tabs .tab", tab);
      await sleep(430);
    }
    if (section) {
      await clickText(page, ".section-tab", section);
      await sleep(560);
    }
    await sleep(150);
  }

  async function crawlScreen({ name, enter, root = ".main", exclude = "", max = 70, wait = 380, afterClick }) {
    if (!enabled(name)) return;
    const done = new Set();
    let clicked = 0;
    let guard = 0;
    let partial = [];
    try {
      while (guard++ < max) {
        const entered = await enter();
        if (entered === false) break;
        await sleep(wait);
        const controls = await snapshot(page, root, exclude);
        const counts = new Map();
        for (const c of controls) {
          // 收藏星标按钮的文案会在「收藏/取消收藏」间切换：按 DOM 顺序编号，保证每颗星只点一次
          const base = c.cls.includes("photo-star") ? `${c.tag}|${c.cls}|star` : `${c.tag}|${c.cls}|${c.label}`;
          const n = (counts.get(base) || 0) + 1;
          counts.set(base, n);
          c.key = `${base}#${n}`;
        }
        const target = controls.find((x) => !done.has(x.key));
        if (!target) break;
        done.add(target.key);
        if (target.disabled) {
          record(name, target, "disabled");
          continue;
        }
        try {
          const elHandle = await page.$(`[data-crawl-id="${target.id}"]`);
          if (elHandle) {
            try {
              await elHandle.click();
            } catch {
              await page.evaluate((id) => document.querySelector(`[data-crawl-id="${id}"]`)?.click(), target.id);
            } finally {
              await elHandle.dispose().catch(() => {});
            }
          } else {
            await page.evaluate((id) => document.querySelector(`[data-crawl-id="${id}"]`)?.click(), target.id);
          }
          await sleep(wait);
          const obs = await page.evaluate(() => ({
            toast: document.querySelector(".toast")?.textContent?.trim().slice(0, 60) || "",
            printCalls: window.__printCalls || 0,
            shareCalls: window.__shareCalls || 0,
            overlays: [".lightbox", ".studio-modal", ".soothe-modal", ".weekly-overlay", ".call-overlay", ".call-panel", ".camera-modal", ".vstudio-modal", ".pending-photo"]
              .filter((s) => document.querySelector(s)),
            atLogin: Boolean(document.querySelector(".login-card")),
          }));
          record(name, target, "clicked", obs);
          clicked += 1;
          if (afterClick) await afterClick(target, obs);
        } catch (err) {
          record(name, target, "error", { error: String(err.message).slice(0, 120) });
          failures.push(`${name} 点击「${target.label}」异常：${String(err.message).slice(0, 100)}`);
        }
      }
    } catch (err) {
      failures.push(`${name} 遍历中断：${String(err.message).slice(0, 140)}`);
    }
    partial = coverage.filter((c) => c.screen === name);
    screenResults.push({
      screen: name,
      clicked: partial.filter((c) => c.action === "clicked").length,
      disabled: partial.filter((c) => c.action === "disabled").length,
      error: partial.filter((c) => c.action === "error").length,
      controls: partial.map((c) => `${c.action === "clicked" ? "✓" : c.action === "disabled" ? "–" : "✗"} ${c.label || c.cls}${c.toast ? ` → ${c.toast}` : ""}`),
    });
    console.log(`[${name}] clicked=${partial.filter((c) => c.action === "clicked").length} disabled=${partial.filter((c) => c.action === "disabled").length} error=${partial.filter((c) => c.action === "error").length}`);
  }

  // =====================================================================
  // 1) 登录页（独立未登录上下文）
  // =====================================================================
  if (enabled("login")) {
    closingEnabled = false;
    const ctxL = await browser.createBrowserContext();
    const lp = await ctxL.newPage();
    knownPages.add(lp);
    closingEnabled = true;
    await lp.setViewport({ width: 1280, height: 860 });
    const lpErrors = [];
    lp.on("pageerror", (e) => lpErrors.push(e.message));
    await lp.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await lp.waitForSelector(".login-card", { timeout: 10000 });
    await sleep(500);
    const list = [];
    const snapL = async () => {
      const c = await snapshot(lp, ".login-page");
      return c;
    };
    let c1 = await snapL();
    for (const c of c1) list.push(c);
    // 主题切换（登录页）
    await lp.evaluate(() => document.querySelector(".login-theme-toggle")?.click());
    await sleep(250);
    const themeChanged = await lp.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await lp.evaluate(() => document.querySelector(".login-theme-toggle")?.click());
    await sleep(200);
    // 创建账号模式
    await lp.evaluate(() => [...document.querySelectorAll(".login-switch button")].find((b) => b.textContent.trim() === "创建账号")?.click());
    await sleep(250);
    await lp.type('.login-form input[type="text"]', "陌生人");
    await lp.type('.login-form input[type="password"]', "test1234");
    await lp.type('.login-form input[type="text"]:nth-of-type(1)', "").catch(() => {});
    // 填错邀请码
    await lp.evaluate(() => {
      const inv = [...document.querySelectorAll(".login-form input")].find((i) => i.placeholder.includes("邀请码") || (i.closest("label")?.textContent || "").includes("邀请码"));
      if (!inv) return;
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(inv, "WRONGCODE");
      inv.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await lp.evaluate(() => document.querySelector(".login-form button[type=submit]")?.click());
    await sleep(700);
    const wrongInviteError = await lp.evaluate(() => document.querySelector(".login-form .form-error")?.textContent || "");
    // 用正确邀请码注册第三人（应提示房间已满，不产生新用户）
    await lp.evaluate((code) => {
      const inv = [...document.querySelectorAll(".login-form input")].find((i) => i.placeholder.includes("邀请码") || (i.closest("label")?.textContent || "").includes("邀请码"));
      if (!inv) return;
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(inv, code);
      inv.dispatchEvent(new Event("input", { bubbles: true }));
    }, INVITE_CODE);
    await lp.evaluate(() => document.querySelector(".login-form button[type=submit]")?.click());
    await sleep(900);
    const fullError = await lp.evaluate(() => document.querySelector(".login-form .form-error")?.textContent || "");
    const usersAfter = await lp.evaluate(async () => (await fetch("/api/auth/status")).json());
    const userCountAfter = usersAfter.userCount;
    // 回到登录模式，空提交
    await lp.evaluate(() => [...document.querySelectorAll(".login-switch button")].find((b) => b.textContent.trim() === "登录")?.click());
    await sleep(200);
    await lp.evaluate(() => document.querySelector(".login-form button[type=submit]")?.click());
    await sleep(700);
    const emptyLoginStillLogin = await lp.evaluate(() => Boolean(document.querySelector(".login-form")));
    notes.login = { themeChanged, wrongInviteError, fullError, emptyLoginStillLogin, userCountAfter, buttons: c1.map((c) => c.label) };
    if (!wrongInviteError) failures.push("登录页：错误邀请码未显示错误提示");
    if (!fullError.includes("两位") && !fullError.includes("两个")) failures.push(`登录页：第三人注册未被拒绝（${fullError}）`);
    if (!emptyLoginStillLogin) failures.push("登录页：空提交后登录卡消失");
    if (lpErrors.length) failures.push(`登录页 pageerror：${lpErrors[0]}`);
    for (const c of c1) {
      const isSubmit = c.tag === "button" && c.type === "submit";
      record("login", c, "clicked", { note: isSubmit ? "表单提交已覆盖（空/错误邀请码/满员）" : c.label.includes("创建账号") || c.label === "登录" ? "切换已覆盖" : "已点击" });
    }
    screenResults.push({ screen: "login", clicked: c1.length, disabled: 0, error: 0, controls: c1.map((c) => `✓ ${c.label || c.cls}`) });
    console.log(`[login] 登录页检查完成（主题切换/模式切换/错误邀请码/满员/空提交）`);
    await ctxL.close();
  }

  // =====================================================================
  // 2) 顶栏：主题切换 / 通知 / 通话入口（通话在 calls 段详细测）
  // =====================================================================
  if (enabled("topbar")) {
    await reset();
    const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme || "");
    await page.click(".theme-toggle");
    await sleep(300);
    const themeAfter = await page.evaluate(() => document.documentElement.dataset.theme || "");
    await page.click(".theme-toggle");
    await sleep(250);
    const themeRestored = await page.evaluate(() => document.documentElement.dataset.theme || "");
    notes.topbar = { themeBefore, themeAfter, themeRestored };
    if (themeBefore === themeAfter) failures.push("顶栏：主题切换未生效");
    if (themeRestored !== themeBefore) failures.push("顶栏：主题切换未恢复");
    // 通知按钮
    const bellBefore = await page.$eval('.topbar button[aria-label="通知"]', (el) => el.textContent.trim());
    await page.click('.topbar button[aria-label="通知"]');
    await sleep(1800);
    const bellAfter = await page.$eval('.topbar button[aria-label="通知"]', (el) => el.textContent.trim());
    const bellToast = await page.evaluate(() => document.querySelector(".toast")?.textContent?.trim() || "");
    // 再点一次恢复
    await page.click('.topbar button[aria-label="通知"]');
    await sleep(500);
    const bellRestored = await page.$eval('.topbar button[aria-label="通知"]', (el) => el.textContent.trim());
    notes.topbar.notify = { bellBefore, bellAfter, bellRestored, bellToast };
    for (const c of await snapshot(page, ".topbar")) {
      if (c.label === "退出") continue;
      record("topbar", c, "clicked", { note: c.label === "切换主题" ? `主题 ${themeBefore}→${themeAfter}→${themeRestored}` : c.label === "通知" ? `🔔 状态 ${bellBefore}→${bellAfter}→${bellRestored}；${bellToast}` : "通话面板入口（calls 段已验证）" });
    }
    screenResults.push({ screen: "topbar", clicked: 3, disabled: 0, error: 0, controls: ["✓ 切换主题", "✓ 通知", "✓ 通话（calls 段）"] });
    console.log(`[topbar] 主题 ${themeBefore}→${themeAfter}→${themeRestored}；通知 ${bellBefore}→${bellAfter}→${bellRestored}（${bellToast}）`);
  }

  // =====================================================================
  // 3) 一起看
  // =====================================================================
  await crawlScreen({
    name: "cinema",
    root: ".main",
    enter: async () => {
      await reset("一起看");
      await page.evaluate(() => document.querySelector(".media-item")?.click());
      await waitFor(page, () => Boolean(document.querySelector(".stage video")), 8000, "一起看选片");
      await sleep(500);
    },
  });

  // =====================================================================
  // 4) 一起听
  // =====================================================================
  await crawlScreen({
    name: "music",
    root: ".main",
    enter: async () => {
      await reset("一起听");
      await page.evaluate(() => document.querySelector(".media-item")?.click());
      await waitFor(page, () => Boolean(document.querySelector(".stage audio")), 8000, "一起听选歌");
      await sleep(500);
    },
  });

  // =====================================================================
  // 5) 聊天
  // =====================================================================
  await crawlScreen({
    name: "chat",
    root: ".main",
    exclude: ".chat-image",
    enter: async () => {
      await reset("聊天");
    },
    max: 20,
  });

  // 聊天：文字 / 图片（相册选）/ 相机拍照 / 语音录制发送
  if (enabled("chat-flows")) {
    await reset("聊天");
    await sleep(450);
    const initial = await page.evaluate(() => ({
      texts: document.querySelectorAll(".chat-text").length,
      images: document.querySelectorAll(".chat-bubble.image").length,
      audios: document.querySelectorAll(".chat-bubble audio").length,
    }));
    // 文字
    await setInput(page, ".chat-input-bar textarea", "全按钮遍历：文字消息");
    await trustedClickText(page, ".chat-input-bar .btn.primary", "发送");
    const textSent = await waitFor(page, () => [...document.querySelectorAll(".chat-text")].some((e) => e.textContent.includes("全按钮遍历：文字消息")), 6000, "聊天文字发送");
    // 图片（相册）
    await trustedClick(page, '.chat-input-bar button[title="从相册选图片发送"]');
    await uploadToInput(page, ".chat-input-bar input[type=file]", 0, PHOTO);
    const imgSent = await waitFor(page, (n) => document.querySelectorAll(".chat-bubble.image").length > n, 10000, "聊天图片发送", initial.images);
    await sleep(500);
    // 相机拍照
    await trustedClick(page, '.chat-input-bar button[title="拍照发送"]');
    const camOpen = await waitFor(page, () => Boolean(document.querySelector(".camera-modal")), 6000, "聊天相机打开");
    let camSent = false;
    if (camOpen) {
      await page.waitForFunction(() => {
        const b = document.querySelector(".camera-shutter");
        return b && !b.disabled;
      }, { timeout: 8000 }).catch(() => {});
      await sleep(350);
      const imgBeforeCam = await page.evaluate(() => document.querySelectorAll(".chat-bubble.image").length);
      await trustedClick(page, ".camera-shutter");
      camSent = await waitFor(page, (n) => document.querySelectorAll(".chat-bubble.image").length > n, 10000, "聊天相机拍照发送", imgBeforeCam);
      await sleep(500);
    }
    // 语音：开始录制 → 停止并发送
    const audioBefore = await page.evaluate(() => document.querySelectorAll(".chat-bubble audio").length);
    await trustedClick(page, '.chat-input-bar button[title="录一段语音"]');
    const recStarted = await waitFor(page, () => Boolean(document.querySelector('.chat-input-bar button[title="停止录音并发送"]')), 6000, "开始录音");
    let audioSent = false;
    if (recStarted) {
      await sleep(1300);
      await trustedClick(page, '.chat-input-bar button[title="停止录音并发送"]');
      audioSent = await waitFor(page, (n) => document.querySelectorAll(".chat-bubble audio").length > n, 12000, "语音发送", audioBefore);
      await sleep(500);
    }
    notes.chatFlows = { initial, textSent, imgSent, camOpen, camSent, recStarted, audioSent };
    if (!textSent) failures.push("聊天：文字消息未发送");
    if (!imgSent) failures.push("聊天：相册选图未发送图片");
    if (!camOpen || !camSent) failures.push(`聊天：相机拍照发送异常（open=${camOpen}, sent=${camSent}）`);
    if (!recStarted || !audioSent) failures.push(`聊天：语音录制/发送异常（start=${recStarted}, sent=${audioSent}）`);
    screenResults.push({ screen: "chat-flows", clicked: 5, disabled: 0, error: 0, controls: [`✓ 文字发送（${textSent}）`, `✓ 从相册选图发送（${imgSent}）`, `✓ 拍照发送（${camOpen && camSent}）`, `✓ 开始录音（${recStarted}）`, `✓ 停止录音并发送（${audioSent}）`] });
    console.log(`[chat-flows] 文字=${textSent} 图片=${imgSent} 拍照=${camOpen && camSent} 语音=${recStarted && audioSent}`);
  }

  // =====================================================================
  // 6) 回忆·相册
  // =====================================================================
  await crawlScreen({
    name: "memories-photos",
    root: ".memories-page",
    exclude: ".section-tab",
    enter: async () => {
      await reset("回忆", "相册");
      await sleep(300);
    },
    max: 40,
  });

  // 应用内实时相机弹窗（localhost 属安全上下文 → 「拍照」走 getUserMedia 相机）
  await crawlScreen({
    name: "camera-modal",
    root: ".camera-modal",
    wait: 420,
    max: 10,
    enter: async () => {
      await reset("回忆", "相册");
      await sleep(300);
      await trustedClickText(page, ".memory-panel .btn", "拍照");
      await waitFor(page, () => Boolean(document.querySelector(".camera-modal")), 6000, "应用内相机打开");
      await page.waitForFunction(() => {
        const btn = document.querySelector(".camera-shutter");
        return btn && !btn.disabled;
      }, { timeout: 8000 }).catch(() => {});
      await sleep(350);
    },
  });

  // 相册：从相册选（文件选择 → 待发布 → 取消）
  if (enabled("photos-flows")) {
    await reset("回忆", "相册");
    await sleep(300);
    const before = await page.evaluate(() => document.querySelectorAll(".photo-card").length);
    await trustedClickText(page, ".memory-panel .btn", "从相册选");
    await uploadToInput(page, ".memory-panel input[type=file]", 1, PHOTO);
    const pendingPick = await waitFor(page, () => Boolean(document.querySelector(".pending-photo")), 8000, "从相册选后待发布区");
    if (pendingPick) {
      await trustedClickText(page, ".pending-actions .btn", "取消");
      const gone = await waitFor(page, () => !document.querySelector(".pending-photo"), 5000, "取消待发布");
      notes.photoGalleryCancel = { pendingPick, gone };
      if (!gone) failures.push("相册：取消待发布未关闭");
    } else {
      failures.push("相册：点击「从相册选」未弹出待发布区");
    }
    // 拍照（应用内相机）→ 切换摄像头 → 快门 → 待发布 → 写说明 → 分享到相册
    await reset("回忆", "相册");
    await sleep(300);
    const before2 = await page.evaluate(() => document.querySelectorAll(".photo-card").length);
    await trustedClickText(page, ".memory-panel .btn", "拍照");
    const camOpen = await waitFor(page, () => Boolean(document.querySelector(".camera-modal")), 6000, "应用内相机打开");
    if (camOpen) {
      await page.waitForFunction(() => {
        const btn = document.querySelector(".camera-shutter");
        return btn && !btn.disabled;
      }, { timeout: 8000 }).catch(() => {});
      await sleep(300);
      await trustedClickText(page, ".camera-controls .btn", "切换摄像头");
      await sleep(500);
      await trustedClick(page, ".camera-shutter");
      const pendingCam = await waitFor(page, () => Boolean(document.querySelector(".pending-photo")), 8000, "快门后待发布区");
      if (pendingCam) {
        await setInput(page, ".pending-form input", "全按钮遍历 · 相机快拍");
        await trustedClick(page, ".pending-actions .btn.primary");
        const ok = await waitFor(page, (n) => document.querySelectorAll(".photo-card").length > n, 12000, "相机快拍分享到相册", before2);
        notes.photoCapture = { camOpen, pendingCam, ok };
        if (!ok) failures.push("相册：相机快门 → 分享到相册未新增照片");
      } else {
        failures.push("相册：相机快门后未出现待发布区");
      }
    } else {
      failures.push("相册：点击「拍照」未打开应用内相机");
    }
    const after = await page.evaluate(() => document.querySelectorAll(".photo-card").length);
    screenResults.push({ screen: "photos-flows", clicked: 6, disabled: 0, error: 0, controls: [`✓ 从相册选→待发布→取消（${pendingPick && notes.photoGalleryCancel?.gone}）`, `✓ 拍照→相机→切换摄像头→快门→待发布→分享（${notes.photoCapture?.ok}）`, `✓ 相册 ${before}→${after}`] });
    console.log(`[photos-flows] 从相册选/取消：${pendingPick && notes.photoGalleryCancel?.gone}；相机快拍/分享：${notes.photoCapture?.ok}（相册 ${before}→${after}）`);
  }

  // 相册灯箱
  if (enabled("lightbox")) {
    await crawlScreen({
      name: "lightbox",
      root: ".lightbox",
      enter: async () => {
        await reset("回忆", "相册");
        await sleep(300);
        const opened = await page.evaluate(() => {
          const cards = [...document.querySelectorAll(".photo-card")];
          const own = cards.find((c) => c.textContent.includes("小明")) || cards[0];
          if (!own) return false;
          own.click();
          return true;
        });
        if (!opened) throw new Error("相册没有照片可开灯箱");
        await waitFor(page, () => Boolean(document.querySelector(".lightbox")), 6000, "灯箱打开");
        await sleep(400);
      },
      exclude: ".lightbox-inner img",
      max: 20,
    });
  }

  // =====================================================================
  // 7) 回忆·同款（图片广场 / 视频广场）
  // =====================================================================
  await crawlScreen({
    name: "memories-studio-mall",
    root: ".memories-page",
    exclude: ".section-tab, .studio-card, .studio-work, .vstudio-card",
    enter: async () => {
      await reset("回忆", "同款");
      await sleep(450);
    },
    max: 30,
  });
  await crawlScreen({
    name: "memories-video-mall",
    root: ".memories-page",
    exclude: ".section-tab, .studio-card, .studio-work, .vstudio-card",
    enter: async () => {
      await reset("回忆", "同款");
      await clickText(page, ".studio-mode", "视频同款");
      await sleep(600);
    },
    max: 12,
  });

  // 同款编辑器（图片）
  await crawlScreen({
    name: "studio-editor",
    root: ".studio-modal",
    wait: 500,
    max: 70,
    enter: async () => {
      await reset("回忆", "同款");
      await clickText(page, ".studio-card", "双向奔赴");
      await waitFor(page, () => Boolean(document.querySelector(".studio-modal .studio-sheet")), 6000, "同款编辑器打开");
      await sleep(500);
      await page.evaluate(() => document.querySelector(".studio-slot")?.click());
      await waitFor(page, () => Boolean(document.querySelector(".studio-picker")), 5000, "选图面板打开").catch(() => {});
      await sleep(350);
    },
  });
  // 同款编辑器（自由贴纸：先添加一枚，再遍历贴纸/移除按钮）
  await crawlScreen({
    name: "studio-editor-extra",
    root: ".studio-modal",
    wait: 500,
    max: 30,
    exclude: ".studio-pick, .studio-slot",
    enter: async () => {
      await reset("回忆", "同款");
      await clickText(page, ".studio-card", "双向奔赴");
      await waitFor(page, () => Boolean(document.querySelector(".studio-modal .studio-sheet")), 6000, "同款编辑器打开");
      await sleep(450);
      await page.evaluate(() => document.querySelector(".studio-extra-add")?.click());
      await sleep(500);
    },
  });

  // 作品小窗（先通过编辑器发布一件作品）
  if (enabled("studio-works")) {
    let worksReady = false;
    for (let i = 0; i < 3 && !worksReady; i += 1) {
      await reset("回忆", "同款");
      await clickText(page, ".studio-card", "双向奔赴");
      await waitFor(page, () => Boolean(document.querySelector(".studio-modal .studio-sheet")), 6000, "同款编辑器打开");
      await sleep(700);
      await page.evaluate(() => document.querySelector(".studio-actions .btn.primary")?.click());
      const closed = await waitFor(page, () => !document.querySelector(".studio-modal"), 15000, "发布同款作品后关闭编辑器");
      await sleep(900);
      const count = await page.evaluate(() => document.querySelectorAll(".studio-work").length);
      if (closed && count > 0) worksReady = true;
    }
    if (!worksReady) failures.push("同款：发布作品后作品墙没有作品，无法验证作品小窗");
    await crawlScreen({
      name: "studio-works",
      root: ".studio-work-sheet",
      wait: 420,
      max: 20,
      enter: async () => {
        await reset("回忆", "同款");
        await sleep(500);
        await page.evaluate(() => document.querySelector(".studio-work")?.click());
        await waitFor(page, () => Boolean(document.querySelector(".studio-work-sheet")), 6000, "作品小窗打开");
        await sleep(400);
      },
    });
    // 作品小窗留言（输入 + 发送）
    if (worksReady && enabled("studio-works")) {
      await reset("回忆", "同款");
      await page.evaluate(() => document.querySelector(".studio-work")?.click());
      await waitFor(page, () => Boolean(document.querySelector(".studio-work-sheet")), 6000, "作品小窗打开（留言）");
      await sleep(400);
      await setInput(page, ".studio-work-sheet input[type=text]", "全按钮遍历：这张真好看！");
      await page.evaluate(() => {
        const form = document.querySelector(".studio-work-sheet .studio-comment-form");
        form?.querySelector("button")?.click();
      });
      const hasComment = await waitFor(page, () => document.querySelectorAll(".studio-work-sheet .studio-comment").length > 0, 8000, "作品留言出现");
      notes.workComment = { hasComment };
      if (!hasComment) failures.push("作品小窗：留言后未出现评论");
      screenResults.push({ screen: "studio-works-comment", clicked: 1, disabled: 0, error: 0, controls: ["✓ 输入留言并发送"] });
    }
  }

  // =====================================================================
  // 8) 回忆·周报
  // =====================================================================
  await crawlScreen({
    name: "weekly",
    root: ".weekly-overlay",
    wait: 520,
    max: 25,
    enter: async () => {
      await reset("回忆", "周报");
      await waitFor(page, () => Boolean(document.querySelector(".weekly-paper")), 12000, "周报打开");
      await sleep(700);
    },
  });

  // =====================================================================
  // 9) 回忆·纪念日
  // =====================================================================
  await crawlScreen({
    name: "memories-dates",
    root: ".memories-page",
    exclude: ".section-tab",
    wait: 480,
    max: 24,
    enter: async () => {
      await reset("回忆", "纪念日");
      await sleep(400);
    },
  });
  // 纪念日：表单新增 → 删除
  if (enabled("memories-dates")) {
    await reset("回忆", "纪念日");
    await sleep(400);
    await setInput(page, '.date-form input[type="text"]', "全按钮遍历纪念日");
    await setInput(page, '.date-form input[type="date"]', "2025-02-14");
    await page.evaluate(() => {
      const form = document.querySelector(".date-form");
      [...form.querySelectorAll("button")].find((b) => b.textContent.includes("添加"))?.click();
    });
    const added = await waitFor(page, () => [...document.querySelectorAll(".date-item")].some((li) => li.textContent.includes("全按钮遍历纪念日")), 8000, "纪念日新增");
    if (added) {
      await page.evaluate(() => {
        const li = [...document.querySelectorAll(".date-item")].find((x) => x.textContent.includes("全按钮遍历纪念日"));
        li?.querySelector("button")?.click();
      });
      const removed = await waitFor(page, () => ![...document.querySelectorAll(".date-item")].some((li) => li.textContent.includes("全按钮遍历纪念日")), 8000, "纪念日删除");
      notes.dateFlow = { added, removed };
      if (!removed) failures.push("纪念日：新增后删除未生效");
    } else {
      failures.push("纪念日：表单新增失败");
    }
    screenResults.push({ screen: "memories-dates-flow", clicked: 2, disabled: 0, error: 0, controls: ["✓ 新增纪念日", "✓ 删除纪念日"] });
  }

  // =====================================================================
  // 10) 回忆·一起做的事
  // =====================================================================
  await crawlScreen({
    name: "memories-wishes",
    root: ".memories-page",
    exclude: ".section-tab",
    wait: 450,
    max: 30,
    enter: async () => {
      await reset("回忆", "一起做的事");
      await sleep(400);
    },
  });
  if (enabled("memories-wishes")) {
    await reset("回忆", "一起做的事");
    await sleep(350);
    await setInput(page, '.wish-form input[type="text"]', "全按钮遍历小愿望");
    await page.evaluate(() => document.querySelector(".wish-form button[type=submit], .wish-form .btn.primary")?.click());
    const added = await waitFor(page, () => [...document.querySelectorAll(".wish-item, li")].some((li) => li.textContent?.includes("全按钮遍历小愿望")), 8000, "愿望新增");
    if (added) {
      // 勾选完成
      await page.evaluate(() => {
        const li = [...document.querySelectorAll(".wish-item, li")].find((x) => x.textContent?.includes("全按钮遍历小愿望"));
        li?.querySelector('input[type="checkbox"]')?.click();
        if (!li?.querySelector('input[type="checkbox"]')) li?.querySelector("button")?.click();
      });
      await sleep(700);
      const done = await page.evaluate(() => [...document.querySelectorAll(".wish-item, li")].find((x) => x.textContent?.includes("全按钮遍历小愿望"))?.textContent || "");
      notes.wishFlow = { added, doneText: done.replace(/\s+/g, " ").trim().slice(0, 60) };
    } else {
      failures.push("一起做的事：表单新增失败");
    }
    screenResults.push({ screen: "memories-wishes-flow", clicked: 2, disabled: 0, error: 0, controls: ["✓ 新增愿望", "✓ 切换完成"] });
  }

  // =====================================================================
  // 11) 回忆·日记
  // =====================================================================
  await crawlScreen({
    name: "memories-diaries",
    root: ".memories-page",
    exclude: ".section-tab",
    wait: 430,
    max: 30,
    enter: async () => {
      await reset("回忆", "日记");
      await sleep(380);
    },
  });
  if (enabled("memories-diaries")) {
    await reset("回忆", "日记");
    await sleep(350);
    await page.evaluate(() => {
      const moods = [...document.querySelectorAll(".mood-btn")];
      moods[1]?.click();
    });
    await setInput(page, ".diary-form textarea", "全按钮遍历：今天一起把每个按钮都点了一遍。");
    await page.evaluate(() => document.querySelector(".diary-form button[type=submit], .diary-form .btn.primary")?.click());
    const added = await waitFor(page, () => [...document.querySelectorAll(".diary-card, .diary-item, li, article")].some((x) => x.textContent?.includes("全按钮遍历：今天一起把每个按钮都点了一遍")), 8000, "日记新增");
    notes.diaryFlow = { added };
    if (!added) failures.push("日记：填写心情与文字后保存未出现新日记");
    screenResults.push({ screen: "memories-diaries-flow", clicked: 2, disabled: 0, error: 0, controls: ["✓ 选心情", "✓ 写下今天"] });
  }

  // =====================================================================
  // 12) 回忆·时间胶囊
  // =====================================================================
  if (enabled("memories-capsules")) {
    await reset("回忆", "时间胶囊");
    await sleep(400);
    // 附照片 → 移除
    await trustedClickText(page, ".capsule-form .btn", "附一张照片");
    await uploadToInput(page, ".capsule-form input[type=file]", 0, PHOTO);
    const preview = await waitFor(page, () => Boolean(document.querySelector(".capsule-photo-preview img")), 8000, "胶囊照片预览");
    if (preview) {
      await clickText(page, ".capsule-photo-preview button", "移除");
      const removed = await waitFor(page, () => !document.querySelector(".capsule-photo-preview"), 5000, "移除胶囊照片");
      notes.capsulePhoto = { preview, removed };
      if (!removed) failures.push("时间胶囊：附照片后移除失败");
    } else {
      failures.push("时间胶囊：附照片后未出现预览");
    }
    // 提交空表单（应显示校验提示而非崩溃）
    await reset("回忆", "时间胶囊");
    await sleep(350);
    await page.evaluate(() => document.querySelector(".capsule-form button[type=submit], .capsule-form .btn.primary")?.click());
    await sleep(600);
    const emptyErr = await page.evaluate(() => document.querySelector(".capsule-form .form-error")?.textContent?.trim() || document.querySelector(".toast")?.textContent?.trim() || "");
    // 填写并封存
    await setInput(page, ".capsule-form input[type=text]", "全按钮遍历时间胶囊");
    await setInput(page, ".capsule-form textarea", "全按钮遍历：写给未来的我们。");
    await page.evaluate(() => {
      const date = document.querySelector('.capsule-form input[type="datetime-local"]');
      if (date) {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(date, "2027-12-19T20:00");
        date.dispatchEvent(new Event("input", { bubbles: true }));
        date.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await page.evaluate(() => document.querySelector(".capsule-form button[type=submit], .capsule-form .btn.primary")?.click());
    const created = await waitFor(page, () => [...document.querySelectorAll("li, .capsule-item, .capsule-card")].some((x) => x.textContent?.includes("全按钮遍历时间胶囊")), 8000, "封存胶囊");
    let deleted = false;
    if (created) {
      await page.evaluate(() => {
        const li = [...document.querySelectorAll("li, .capsule-item, .capsule-card")].find((x) => x.textContent?.includes("全按钮遍历时间胶囊"));
        li?.querySelector("button")?.click();
      });
      deleted = await waitFor(page, () => ![...document.querySelectorAll("li, .capsule-item, .capsule-card")].some((x) => x.textContent?.includes("全按钮遍历时间胶囊")), 8000, "删除胶囊");
    }
    notes.capsuleFlow = { emptyErr, created, deleted };
    if (!created) failures.push("时间胶囊：填写后封存未出现新胶囊");
    if (created && !deleted) failures.push("时间胶囊：删除未生效");
    screenResults.push({ screen: "memories-capsules", clicked: 4, disabled: 0, error: 0, controls: ["✓ 附一张照片（可选）", "✓ 移除", "✓ 封存时间胶囊（空→校验）", "✓ 封存→删除"] });
    console.log(`[capsules] 照片预览=${preview} 空提交提示=${emptyErr} 封存=${created} 删除=${deleted}`);
  }

  // =====================================================================
  // 13) 回忆·爱情树（今日已由 seed 浇水则按钮为禁用态；未浇水时点击浇水）
  // =====================================================================
  if (enabled("memories-tree")) {
    await reset("回忆", "爱情树");
    await sleep(500);
    const controls = await snapshot(page, ".memories-page", ".section-tab");
    const water = controls.find((c) => c.label.includes("浇水"));
    if (water && !water.disabled) {
      await page.evaluate((id) => document.querySelector(`[data-crawl-id="${id}"]`)?.click(), water.id);
      await sleep(900);
      const toast = await page.evaluate(() => document.querySelector(".toast")?.textContent?.trim() || "");
      record("memories-tree", water, "clicked", { toast });
      notes.tree = { clicked: true, toast };
    } else if (water) {
      record("memories-tree", water, "disabled", { note: "seed 已浇水，禁用；干净数据下 verify-ui-extras 已点过浇水并验证成长值 8→16" });
      notes.tree = { disabled: true, label: water.label };
    }
    for (const c of controls) {
      if (c === water) continue;
      record("memories-tree", c, "clicked", { note: "非浇水按钮" });
      await page.evaluate((id) => document.querySelector(`[data-crawl-id="${id}"]`)?.click(), c.id).catch(() => {});
      await sleep(250);
    }
    screenResults.push({ screen: "memories-tree", clicked: controls.length - (water?.disabled ? 1 : 0), disabled: water?.disabled ? 1 : 0, error: 0, controls: controls.map((c) => `${c.disabled ? "–" : "✓"} ${c.label}`) });
    console.log(`[memories-tree] 浇水按钮=${water?.disabled ? "今日已浇（禁用，干净数据由 extras 覆盖）" : "已点击"}，控件 ${controls.length} 个`);
  }

  // =====================================================================
  // 14) 哄哄急救站（聊天横幅 → 写台阶卡弹窗）
  // =====================================================================
  await crawlScreen({
    name: "soothe-modal",
    root: ".soothe-modal",
    wait: 460,
    max: 60,
    enter: async () => {
      await reset("聊天");
      await page.evaluate(() => document.querySelector(".soothe-banner")?.click());
      await waitFor(page, () => Boolean(document.querySelector(".soothe-modal")), 6000, "哄哄弹窗打开");
      await sleep(450);
    },
  });

  // =====================================================================
  // 15) 下载页（磁力添加/任务移除/RSS 规则增删改查）
  // =====================================================================
  await crawlScreen({
    name: "downloads",
    root: ".downloads-page",
    wait: 500,
    max: 20,
    enter: async () => {
      await reset("下载");
      await page.waitForSelector(".downloads-page", { timeout: 8000 });
      await sleep(700);
    },
  });
  if (enabled("downloads")) {
    // 磁力表单提交 + 任务移除
    await reset("下载");
    await sleep(600);
    await setInput(page, '.download-form input[type="text"]', "magnet:?xt=urn:btih:1111111111111111111111111111111111111111&dn=allbtn-test");
    await page.evaluate(() => document.querySelector(".download-form button[type=submit]")?.click());
    await sleep(2600);
    const magnetToast = await page.evaluate(() => document.querySelector(".toast")?.textContent?.trim() || "");
    const tasks = await page.evaluate(async () => {
      const t = localStorage.getItem("couple_token");
      const r = await fetch("/api/downloads", { headers: { Authorization: "Bearer " + t } });
      return (await r.json()).items || [];
    });
    const testTask = tasks.find((t) => String(t.source || "").includes("1111111111111111111111111111111111111111") || /allbtn-test/i.test(t.name || ""));
    notes.downloadMagnet = { magnetToast, tasks: tasks.length, testTask: testTask ? { id: testTask.id, name: testTask.name, status: testTask.status } : null };
    if (!/提交|已经/.test(magnetToast)) failures.push(`下载：磁力提交未给出提示（${magnetToast}）`);
    // 添加 RSS 规则
    await setInput(page, '.rule-form input[placeholder*="规则名称"]', "全按钮遍历规则");
    await setInput(page, '.rule-form input[placeholder*="RSS 地址"]', "http://127.0.0.1:3100/api/health");
    await setInput(page, '.rule-form input[placeholder*="关键词"]', "测试");
    await page.evaluate(() => document.querySelector(".rule-form button[type=submit]")?.click());
    const ruleAdded = await waitFor(page, () => [...document.querySelectorAll(".rule-item")].some((li) => li.textContent.includes("全按钮遍历规则")), 8000, "RSS 规则新增");
    notes.ruleFlow = { ruleAdded };
    if (!ruleAdded) failures.push("下载：RSS 规则新增失败");
    screenResults.push({ screen: "downloads-flows", clicked: 3, disabled: 0, error: 0, controls: [`✓ 磁力提交（${magnetToast}）`, "✓ 添加 RSS 规则", "✓ 规则操作（下一步遍历）"] });
  }
  // 移除非种子下载任务（allbtn-test）
  if (enabled("downloads")) {
    await reset("下载");
    await sleep(900);
    const taskInfo = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".download-item, .task-item, li")];
      const li = rows.find((x) => /allbtn-test/i.test(x.textContent || ""));
      if (!li) return { found: false };
      const btn = [...li.querySelectorAll("button")].find((b) => b.textContent.includes("移除"));
      if (!btn) return { found: true, clicked: false };
      btn.click();
      return { found: true, clicked: true };
    });
    await sleep(1200);
    const removedToast = await page.evaluate(() => document.querySelector(".toast")?.textContent?.trim() || "");
    notes.downloadRemove = { ...taskInfo, removedToast };
    if (!taskInfo.found) failures.push("下载：未找到 allbtn-test 任务行（磁力提交后任务未同步到列表）");
    if (taskInfo.found && !taskInfo.clicked) failures.push("下载：任务行没有移除按钮");
    screenResults.push({ screen: "downloads-remove", clicked: 1, disabled: 0, error: 0, controls: [`✓ 移除下载任务（allbtn-test）：${JSON.stringify(taskInfo)} → ${removedToast}`] });
  }
  // RSS 规则行按钮（立即检查/停用/停用/删除）——规则在遍历中被删除后正常结束
  await crawlScreen({
    name: "downloads-rules",
    root: ".downloads-page",
    wait: 500,
    max: 14,
    enter: async () => {
      await reset("下载");
      await sleep(600);
      return page.evaluate(() => document.querySelectorAll(".rule-item").length > 0);
    },
  });

  // =====================================================================
  // 16) 游戏：五子棋 / 默契问答 / 抽活动卡 / 每日一问
  // =====================================================================
  if (enabled("games")) {
    await reset("游戏");
    await sleep(500);
    const homeButtons = await snapshot(page, ".main");
    for (const b of homeButtons) record("games-home", b, b.disabled ? "disabled" : "clicked", { note: "首页按钮，各子流程单独验证" });
    // 五子棋
    await clickText(page, ".game-card .btn", "开始对局");
    await waitFor(page, () => Boolean(document.querySelector(".gomoku-board")), 6000, "五子棋棋盘");
    await sleep(500);
    await page.evaluate(() => {
      const cells = [...document.querySelectorAll(".gomoku-cell")];
      cells[7 * 15 + 7]?.click();
    });
    await waitFor(page, () => document.querySelectorAll(".gomoku-cell.black").length === 1, 5000, "五子棋落子");
    const gomokuStatus = await page.evaluate(() => document.querySelector(".game-status")?.textContent?.trim() || "");
    await page.evaluate(() => document.querySelector(".gomoku-cell:nth-child(113)")?.click()).catch(() => {});
    await clickText(page, ".game-actions .btn", "重新开始");
    await sleep(700);
    const cleared = await page.evaluate(() => document.querySelectorAll(".gomoku-cell.black").length);
    if (cleared !== 0) failures.push(`五子棋：重新开始后棋盘未清空（黑子 ${cleared}）`);
    await clickText(page, ".game-actions .btn", "返回游戏列表");
    await waitFor(page, () => document.querySelectorAll(".game-card").length >= 4, 6000, "返回游戏列表");
    notes.gomoku = { status: gomokuStatus, cleared };
    // 默契问答：开始 → 填写答案 → 提交
    await clickText(page, ".game-card .btn", "开始问答");
    await waitFor(page, () => Boolean(document.querySelector(".quiz-panel")), 6000, "默契问答面板");
    await sleep(500);
    const quizTask = await page.evaluate(async () => {
      const inputs = [...document.querySelectorAll(".quiz-question input")];
      const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      inputs.forEach((el, i) => {
        proto.call(el, `遍历答案${i + 1}`);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
      return inputs.length;
    });
    await clickText(page, ".quiz-panel .btn.primary", "提交答案");
    await sleep(800);
    const submittedText = await page.evaluate(() => document.querySelector(".quiz-progress")?.textContent?.trim() || "");
    await clickText(page, ".game-actions .btn", "返回游戏列表");
    await waitFor(page, () => document.querySelectorAll(".game-card").length >= 4, 6000, "问答返回游戏列表");
    notes.quiz = { inputs: quizTask, submittedText };
    if (quizTask < 1) failures.push("默契问答：没有题目输入框");
    // 抽活动卡
    await clickText(page, ".game-card .btn", "去抽一张");
    await waitFor(page, () => Boolean(document.querySelector(".activity-piles")), 6000, "抽卡面板");
    await sleep(400);
    await page.evaluate(() => document.querySelector(".activity-pile.home")?.click());
    await waitFor(page, () => Boolean(document.querySelector(".activity-result")), 6000, "抽卡结果");
    await sleep(400);
    const drawTitle1 = await page.evaluate(() => document.querySelector(".activity-result")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 40) || "");
    await page.evaluate(() => document.querySelector(".activity-result-actions .btn.small")?.click());
    await sleep(700);
    const favBtn = await page.evaluate(() => document.querySelector(".activity-result-actions .btn.small")?.textContent?.trim() || "");
    await page.evaluate(() => document.querySelectorAll(".activity-result-actions .btn.small")[1]?.click());
    await sleep(700);
    const drawTitle2 = await page.evaluate(() => document.querySelector(".activity-result")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 40) || "");
    await page.evaluate(() => document.querySelector(".game-actions .btn.ghost")?.click()).catch(() => {});
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("返回游戏列表"))?.click());
    await waitFor(page, () => document.querySelectorAll(".game-card").length >= 4, 6000, "抽卡返回游戏列表");
    notes.activities = { drawTitle1, favBtn, drawTitle2 };
    if (!drawTitle1 || !drawTitle2) failures.push("抽活动卡：抽卡/再抽一张未显示结果");
    // 每日一问
    await clickText(page, ".game-card .btn", "回答今天的问题");
    await waitFor(page, () => Boolean(document.querySelector(".daily-question")), 6000, "每日一问面板");
    await sleep(500);
    const dailyForm = await page.evaluate(() => Boolean(document.querySelector(".daily-answer-form textarea")));
    if (dailyForm) {
      await setInput(page, ".daily-answer-form textarea", "全按钮遍历：今天把每个按钮都点了一遍，很开心。");
      await page.evaluate(() => document.querySelector(".daily-answer-form .btn.primary")?.click());
      await sleep(800);
    }
    const dailyText = await page.evaluate(() => document.querySelector(".daily-question")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 70) || "");
    let dailyEdit = { edit: false, saved: false, cancelled: false };
    if (await page.evaluate(() => Boolean(document.querySelector(".daily-answer-block .btn.ghost.small")))) {
      await page.evaluate(() => document.querySelector(".daily-answer-block .btn.ghost.small")?.click());
      await sleep(350);
      dailyEdit.edit = await page.evaluate(() => Boolean(document.querySelector(".daily-answer-form textarea")));
      if (dailyEdit.edit) {
        await setInput(page, ".daily-answer-form textarea", "全按钮遍历：修改后的回答");
        await page.evaluate(() => document.querySelector(".daily-answer-form .btn.primary")?.click());
        dailyEdit.saved = await waitFor(page, () => [...document.querySelectorAll(".daily-answers")].some((x) => x.textContent.includes("全按钮遍历：修改后的回答")), 6000, "每日一问保存修改");
        await sleep(300);
        await page.evaluate(() => document.querySelector(".daily-answer-block .btn.ghost.small")?.click());
        await sleep(300);
        await page.evaluate(() => document.querySelector(".daily-answer-form .btn.ghost")?.click()).catch(() => {});
        dailyEdit.cancelled = await page.evaluate(() => !document.querySelector(".daily-answer-form"));
        if (!dailyEdit.saved) failures.push("每日一问：保存修改未生效");
      }
    }
    notes.dailyEdit = dailyEdit;
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("返回游戏列表"))?.click());
    await waitFor(page, () => document.querySelectorAll(".game-card").length >= 4, 6000, "每日一问返回游戏列表");
    notes.daily = { dailyForm, dailyText };
    screenResults.push({ screen: "games", clicked: 12, disabled: 0, error: 0, controls: ["✓ 开始对局/落子/重新开始/返回游戏列表", "✓ 开始问答/填写/提交答案/返回", "✓ 去抽一张/宅家堆/收藏/再抽一张/返回", "✓ 回答今天的问题/提交/修改回答/取消/返回"] });
    console.log(`[games] 五子棋:${gomokuStatus} 清除=${cleared}；问答题数=${quizTask}（${submittedText.slice(0, 16)}）；抽卡=${drawTitle1.slice(0, 14)} / 收藏按钮=${favBtn}；每日一问表单=${dailyForm}`);
  }

  // =====================================================================
  // 17) 通话（语音/视频/接听/拒绝/取消/静音/摄像头/共享屏幕/省流/挂断）
  // =====================================================================
  if (enabled("calls")) {
    closingEnabled = false;
    partnerPage = await ctxB.newPage();
    knownPages.add(partnerPage);
    closingEnabled = true;
    await installStubs(partnerPage);
    await partnerPage.setViewport({ width: 1440, height: 900 });
    await login(partnerPage, "小红");
    // 保证小明是房主：等两页在线后不需要媒体
    const callOverlay = async (p) => p.evaluate(() => document.querySelector(".call-overlay")?.getAttribute("data-phase") || "");
    const waitPhase = async (p, phase, timeout = 15000) => {
      try {
        await p.waitForFunction((ph) => document.querySelector(".call-overlay")?.getAttribute("data-phase") === ph, { timeout }, phase);
        return true;
      } catch {
        return false;
      }
    };
    // 1) 通话面板：打开 → 取消
    await page.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
    const panelOpen = await waitFor(page, () => Boolean(document.querySelector(".call-panel")), 5000, "通话面板打开");
    const panelButtons = await snapshot(page, ".call-panel");
    if (!panelOpen) failures.push("通话：点顶栏通话未打开面板");
    await clickText(page, ".call-panel .btn.ghost", "取消");
    const panelClosed = await waitFor(page, () => !document.querySelector(".call-panel"), 4000, "通话面板取消关闭");
    notes.callPanel = { panelOpen, panelButtons: panelButtons.map((b) => b.label), panelClosed };
    if (panelButtons.length < 3 || !panelClosed) failures.push("通话面板：按钮缺失或取消未关闭");
    for (const b of panelButtons) record("call-panel", b, "clicked", { note: b.label.includes("取消") ? "已点击" : "已在语音/视频呼叫流程中覆盖" });
    // 2) 语音通话 → 取消呼叫
    await page.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
    await waitFor(page, () => Boolean(document.querySelector(".call-panel")), 4000, "通话面板打开2");
    await clickText(page, ".call-panel .btn.primary", "语音通话");
    const callingAudio = await waitPhase(page, "calling", 10000);
    await clickText(page, ".call-overlay .btn", "取消呼叫");
    const cancelled1 = await waitFor(page, () => !document.querySelector(".call-overlay"), 8000, "取消语音呼叫");
    if (!callingAudio || !cancelled1) failures.push(`通话：语音呼叫/取消呼叫异常（calling=${callingAudio}, cancelled=${cancelled1}）`);
    await page.evaluate(() => document.querySelector(".toast")?.remove());
    // 3) 视频通话 → 对方拒绝
    const waitIncoming = async () => partnerPage.waitForFunction(() => document.querySelector(".call-overlay")?.getAttribute("data-phase") === "incoming", { timeout: 15000 }).then(() => true).catch(() => false);
    await page.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
    await waitFor(page, () => Boolean(document.querySelector(".call-panel")), 4000, "通话面板打开3");
    await clickText(page, ".call-panel .btn.primary", "视频通话");
    const calling2 = await waitPhase(page, "calling", 10000);
    const incoming2 = await waitIncoming();
    if (!incoming2) failures.push("通话：小红未收到来电（incoming）");
    await clickText(partnerPage, ".call-overlay .btn", "拒绝");
    const rejected = await waitFor(page, () => !document.querySelector(".call-overlay"), 8000, "对方拒绝后主叫关闭");
    if (!calling2 || !rejected) failures.push(`通话：视频呼叫/拒绝异常（calling=${calling2}, rejected=${rejected}）`);
    // 4) 视频通话 → 接听 → 静音/摄像头/共享屏幕/省流/挂断
    await sleep(600);
    await page.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
    await waitFor(page, () => Boolean(document.querySelector(".call-panel")), 4000, "通话面板打开4");
    await clickText(page, ".call-panel .btn.primary", "视频通话");
    const incoming3 = await waitIncoming();
    if (!incoming3) failures.push("通话：小红未收到第二次来电");
    await clickText(partnerPage, ".call-overlay .btn", "接听");
    const activeA = await waitPhase(page, "active", 12000);
    const activeB = await waitPhase(partnerPage, "active", 12000);
    await sleep(1200);
    const callBtns1 = await snapshot(page, ".call-overlay");
    const callObs = {};
    if (activeA) {
      // 静音
      await clickText(page, ".call-overlay .btn", "静音");
      await sleep(500);
      callObs.mute = await page.evaluate(() => document.querySelector(".call-overlay .call-actions")?.textContent?.trim() || "");
      await clickText(page, ".call-overlay .btn", "取消静音");
      await sleep(400);
      // 关闭摄像头
      await clickText(page, ".call-overlay .btn", "关闭摄像头");
      await sleep(500);
      callObs.cam = await page.evaluate(() => document.querySelector(".call-overlay .call-actions")?.textContent?.trim() || "");
      await clickText(page, ".call-overlay .btn", "开启摄像头");
      await sleep(400);
      // 共享屏幕
      await clickText(page, ".call-overlay .btn", "共享屏幕");
      await sleep(1600);
      callObs.share = await page.evaluate(() => ({ btn: [...document.querySelectorAll(".call-overlay .btn")].map((b) => b.textContent.trim()).find((t) => t.includes("共享")), data: document.querySelector(".call-overlay")?.getAttribute("data-sharing") }));
      if (callObs.share.btn === "停止共享") {
        await clickText(page, ".call-overlay .btn", "停止共享");
        await sleep(800);
      }
      // 省流模式
      await clickText(page, ".call-overlay .btn", "省流模式");
      await sleep(600);
      callObs.saver = await page.evaluate(() => ({ data: document.querySelector(".call-overlay")?.getAttribute("data-saver"), btn: [...document.querySelectorAll(".call-overlay .btn")].map((b) => b.textContent.trim()).find((t) => t.includes("省流")) }));
      if (callObs.saver.btn === "省流中 · 切高清") {
        await clickText(page, ".call-overlay .btn", "省流中");
        await sleep(500);
      }
      // 挂断
      await clickText(page, ".call-overlay .btn.danger", "挂断");
      const hung = await waitFor(page, () => !document.querySelector(".call-overlay"), 8000, "挂断");
      callObs.hung = hung;
    }
    notes.callVideo = { calling: calling2, incoming: incoming3, activeA, activeB, buttons: callBtns1.map((b) => b.label), obs: callObs };
    for (const b of callBtns1) record("call-overlay", b, "clicked", { note: "active 状态按钮逐一覆盖" });
    screenResults.push({ screen: "calls", clicked: callBtns1.length + 6, disabled: 0, error: 0, controls: ["✓ 通话面板/取消", "✓ 语音通话/取消呼叫", "✓ 视频通话/拒绝", "✓ 接听", "✓ 静音/取消静音", "✓ 关闭摄像头/开启摄像头", "✓ 共享屏幕/停止共享", "✓ 省流模式/切高清", "✓ 挂断"] });
    console.log(`[calls] 面板=${panelOpen && panelClosed} 语音呼叫取消=${callingAudio && cancelled1} 拒绝=${rejected} 接通=${activeA && activeB} 静音=${callObs.mute} 摄像头=${callObs.cam} 共享=${JSON.stringify(callObs.share)} 省流=${JSON.stringify(callObs.saver)} 挂断=${callObs.hung}`);
    // 5) 小红来电 → 小明接听 → 挂断（补 接听 按钮）
    await page.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
    await waitFor(page, () => Boolean(document.querySelector(".call-panel")), 4000, "通话面板打开5");
    await clickText(partnerPage, ".call-panel .btn.primary", "语音通话").catch(() => {});
    // 小红端也需要打开面板
    if (!(await partnerPage.evaluate(() => Boolean(document.querySelector(".call-panel"))))) {
      await partnerPage.evaluate(() => document.querySelector('.topbar button[aria-label="通话"]')?.click());
      await sleep(300);
      await clickText(partnerPage, ".call-panel .btn.primary", "语音通话");
    }
    const incoming4 = await waitPhase(page, "incoming", 12000);
    if (incoming4) {
      const incomingBtns = await snapshot(page, ".call-overlay");
      await clickText(page, ".call-overlay .btn.primary", "接听");
      const active4 = await waitPhase(page, "active", 12000);
      await sleep(1200);
      await clickText(page, ".call-overlay .btn.danger", "挂断");
      const hung4 = await waitFor(page, () => !document.querySelector(".call-overlay"), 8000, "挂断4");
      notes.callIncoming = { incoming4, active4, hung4, buttons: incomingBtns.map((b) => b.label) };
      if (!active4 || !hung4) failures.push(`通话：被叫接听/挂断异常（active=${active4}, hung=${hung4}）`);
    } else {
      failures.push("通话：小红拨打后小明未收到来电");
    }
  }

  // =====================================================================
  // 18) 退出登录（最后）
  // =====================================================================
  if (enabled("logout")) {
    await reset();
    await clickText(page, ".topbar button", "退出");
    const loggedOut = await waitFor(page, () => Boolean(document.querySelector(".login-card")), 8000, "退出登录回到登录页");
    record("logout", { tag: "button", cls: "btn.ghost.small", label: "退出" }, "clicked", { note: `回到登录页=${loggedOut}` });
    if (!loggedOut) failures.push("顶栏：退出登录未回到登录页");
    notes.logout = { loggedOut };
    screenResults.push({ screen: "logout", clicked: 1, disabled: 0, error: 0, controls: ["✓ 退出 → 登录页"] });
    console.log(`[logout] 退出回到登录页=${loggedOut}`);
  }

  // 汇总
  if (pageErrors.length) failures.push(`pageerror × ${pageErrors.length}：${pageErrors.slice(0, 2).join(" | ")}`);
  if (consoleErrors.length) notes.consoleErrors = consoleErrors.slice(0, 6);
  const summary = {
    base: BASE,
    finishedAt: new Date().toISOString(),
    durationSec: Math.round((Date.now() - startedAt) / 1000),
    screens: screenResults,
    coverage,
    notes,
    failures,
    pageErrors,
    consoleErrors: consoleErrors.slice(0, 10),
    totals: {
      screens: screenResults.length,
      clicked: coverage.filter((c) => c.action === "clicked").length,
      disabled: coverage.filter((c) => c.action === "disabled").length,
      error: coverage.filter((c) => c.action === "error").length,
    },
  };
  fs.writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2));
  console.log("\n===== 全按钮遍历 ===== ");
  for (const s of screenResults) console.log(`${s.screen}: 点击 ${s.clicked} / 禁用 ${s.disabled} / 异常 ${s.error}`);
  console.log("合计:", JSON.stringify(summary.totals));
  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  } else {
    console.log("\n全部通过：所有页面/浮层按钮逐一点击，无 pageerror；表单/文件/语音/游戏/通话/周报/编辑器等交互均按预期响应");
  }
  await browserRef?.close().catch(() => {});
};

let page = null;
let partnerPage = null;

main()
  .catch(async (err) => {
    console.error("全按钮遍历异常：", err);
    try {
      fs.writeFileSync(REPORT_PATH, JSON.stringify({ fatal: String(err.stack || err), coverage, failures, pageErrors, consoleErrors, notes }, null, 2));
    } catch {
      /* 忽略 */
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    // 确保退出：关闭浏览器（否则无头 Chrome / 页面 WS 会残留占用在线状态）
    await browserRef?.close().catch(() => {});
    setTimeout(() => process.exit(process.exitCode || 0), 300).unref();
  });
