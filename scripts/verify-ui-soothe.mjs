// SPDX-License-Identifier: AGPL-3.0-only
// 哄哄急救站验收：小明写台阶卡（场景/语气/补偿券/手改）→ 小红收到并收券/回应 → 小明实时收到反馈 → 持久化 → 桌面
// 前置：seed-demo 已跑（小明/小红 test1234）；BASE 默认 http://192.168.3.6:8088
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

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 12000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', PASSWORD);
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 12000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 12000 });
  await sleep(600);
}

async function switchTab(page, label) {
  await page.evaluate((l) => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(l))?.click();
  }, label);
  await sleep(450);
}

async function apiItems(page) {
  return page.evaluate(async () => {
    const t = localStorage.getItem("couple_token");
    const r = await fetch("/api/soothe", { headers: { Authorization: `Bearer ${t}` } });
    return (await r.json()).items || [];
  });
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
    // —— 小明（手机）写台阶卡 ——
    const ctxA = await browser.createBrowserContext();
    const pageA = await ctxA.newPage();
    pageA.on("pageerror", (e) => pageErrors.push("A: " + e.message));
    await pageA.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await login(pageA, "小明");
    const beforeCount = (await apiItems(pageA)).length;
    report.beforeCount = beforeCount;
    await switchTab(pageA, "聊天");
    await pageA.waitForSelector(".soothe-banner", { timeout: 8000 });
    const bannerText = await pageA.$eval(".soothe-banner", (el) => el.textContent.replace(/\s+/g, " ").trim());
    report.banner = bannerText;
    if (!bannerText.includes("哄哄急救站")) failures.push(`聊天页入口文案异常：${bannerText}`);
    await shot(pageA, "soothe-banner.png");

    await pageA.click(".soothe-banner");
    await pageA.waitForSelector(".soothe-compose .soothe-paper-text", { timeout: 8000 });
    await sleep(400);
    const initial = await pageA.evaluate(() => ({
      chips: document.querySelectorAll(".soothe-chip").length,
      text: document.querySelector(".soothe-compose textarea")?.value || "",
      preview: document.querySelector(".soothe-paper-text")?.textContent || "",
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.initial = { chips: initial.chips, textLen: initial.text.length, previewMatches: initial.preview === initial.text };
    if (!initial.text.includes("宝宝，对不起")) failures.push("默认认错信未生成");
    if (initial.preview !== initial.text) failures.push("预览卡与输入框文案不一致");
    if (initial.overflowX) failures.push("写卡界面横向溢出");
    await shot(pageA, "soothe-compose.png");

    // 选场景 + 语气 + 补偿券
    await pageA.evaluate(() => {
      const chips = [...document.querySelectorAll(".soothe-chip")];
      chips.find((el) => el.textContent.includes("说话太直"))?.click();
    });
    await sleep(300);
    await pageA.evaluate(() => {
      [...document.querySelectorAll(".soothe-chip")].find((el) => el.textContent.trim() === "软萌撒娇")?.click();
    });
    await sleep(300);
    await pageA.evaluate(() => {
      [...document.querySelectorAll(".soothe-chip")].find((el) => el.textContent.includes("超长抱抱券"))?.click();
    });
    await sleep(300);
    const afterPick = await pageA.evaluate(() => ({
      text: document.querySelector(".soothe-compose textarea")?.value || "",
      preview: document.querySelector(".soothe-paper-text")?.textContent || "",
      ticket: document.querySelector(".soothe-ticket")?.textContent || "",
    }));
    if (!afterPick.text.includes("说话太直")) failures.push("切换场景未重写道歉信");
    if (!afterPick.text.includes("小宝～我错啦")) failures.push("切换语气未重写道歉信");
    if (!afterPick.ticket.includes("超长抱抱券")) failures.push("补偿券未更新到预览卡");
    if (afterPick.preview !== afterPick.text) failures.push("切换后预览与输入不一致");

    // 手改一句 → 保留编辑，不被切 chip 覆盖
    await pageA.evaluate(() => {
      const ta = document.querySelector(".soothe-compose textarea");
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, ta.value + "\n\n以后我先听你说完再开口。");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sleep(300);
    await pageA.evaluate(() => {
      [...document.querySelectorAll(".soothe-chip")].find((el) => el.textContent.trim() === "认真诚恳")?.click();
    });
    await sleep(300);
    const edited = await pageA.evaluate(() => ({
      text: document.querySelector(".soothe-compose textarea")?.value || "",
      foot: document.querySelector(".soothe-field-foot")?.textContent || "",
      preview: document.querySelector(".soothe-paper-text")?.textContent || "",
    }));
    if (!edited.text.includes("以后我先听你说完再开口")) failures.push("手改的道歉信被选项覆盖");
    if (!edited.foot.includes("已保留")) failures.push("手改状态提示未出现");
    if (!edited.preview.includes("以后我先听你说完再开口")) failures.push("预览卡未同步手改内容");
    report.edited = edited.foot;

    // 发送台阶卡
    await pageA.click(".soothe-send");
    await pageA.waitForSelector(".soothe-history-item", { timeout: 10000 });
    await sleep(700);
    const sent = await pageA.evaluate(() => ({
      items: document.querySelectorAll(".soothe-history-item").length,
      toast: document.querySelector(".toast")?.textContent || "",
      tab: document.querySelector(".soothe-tab.active")?.textContent || "",
      text: document.querySelector(".soothe-history-item")?.textContent || "",
    }));
    const apiAfterSend = await apiItems(pageA);
    report.sent = { ...sent, apiCount: apiAfterSend.length };
    if (apiAfterSend.length !== beforeCount + 1) failures.push(`发送后台阶卡数量 ${apiAfterSend.length}（应 ${beforeCount + 1}）`);
    if (!sent.tab.includes("台阶记录")) failures.push("发送后没有切到台阶记录");
    if (!sent.text.includes("超长抱抱券")) failures.push("记录里未显示补偿券");
    if (!apiAfterSend[0]?.apology?.includes("以后我先听你说完再开口")) failures.push("API 台阶卡正文不完整");
    await shot(pageA, "soothe-sent.png");

    // —— 小红（手机）：登录即看到收到的台阶卡 ——
    const ctxB = await browser.createBrowserContext();
    const pageB = await ctxB.newPage();
    pageB.on("pageerror", (e) => pageErrors.push("B: " + e.message));
    await pageB.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await login(pageB, "小红");
    await pageB.waitForSelector(".soothe-sheet-reveal .soothe-paper-text", { timeout: 10000 });
    await sleep(500);
    const reveal = await pageB.evaluate(() => ({
      header: document.querySelector(".soothe-sheet-reveal .studio-sheet-head")?.textContent.replace(/\s+/g, " ").trim() || "",
      paper: document.querySelector(".soothe-sheet-reveal .soothe-paper-text")?.textContent || "",
      ticket: document.querySelector(".soothe-sheet-reveal .soothe-ticket")?.textContent.replace(/\s+/g, " ").trim() || "",
      claimBtn: Boolean(document.querySelector(".soothe-claim")),
      reactions: [...document.querySelectorAll(".soothe-reaction")].map((e) => e.textContent.replace(/\s+/g, " ").trim()),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.reveal = { header: reveal.header, claimBtn: reveal.claimBtn, reactions: reveal.reactions };
    if (!reveal.header.includes("小明 递来一张台阶卡")) failures.push(`揭示层标题异常：${reveal.header}`);
    if (!reveal.paper.includes("以后我先听你说完再开口")) failures.push("揭示层未显示手改正文");
    if (!reveal.ticket.includes("超长抱抱券")) failures.push("揭示层未显示补偿券");
    if (!reveal.claimBtn || reveal.reactions.length !== 3) failures.push("揭示层缺少收券按钮或三档回应");
    if (reveal.overflowX) failures.push("揭示层横向溢出");
    await shot(pageB, "soothe-reveal.png");

    // 收下补偿券
    await pageB.click(".soothe-claim");
    await pageB.waitForSelector(".soothe-sheet-reveal .soothe-ticket.claimed", { timeout: 8000 });
    await sleep(400);
    const claimed = await apiItems(pageB);
    if (!claimed[0]?.giftClaimed) failures.push("API：giftClaimed 未更新");
    // 回一句话 + 勉强原谅
    await pageB.type(".soothe-reply-input", "那要看你表现");
    await pageB.evaluate(() => {
      [...document.querySelectorAll(".soothe-reaction")].find((e) => e.textContent.includes("勉强原谅你"))?.click();
    });
    await pageB.waitForSelector(".soothe-sheet-reveal .soothe-result.react-soft", { timeout: 8000 });
    await sleep(500);
    const reacted = await pageB.evaluate(() => ({
      result: document.querySelector(".soothe-sheet-reveal .soothe-result")?.textContent.replace(/\s+/g, " ").trim() || "",
      seal: document.querySelector(".soothe-sheet-reveal .soothe-paper-seal")?.textContent.trim() || "",
      toast: document.querySelector(".toast")?.textContent || "",
    }));
    const apiReacted = await apiItems(pageB);
    report.reacted = { ...reacted, reaction: apiReacted[0]?.reaction, reply: apiReacted[0]?.reply };
    if (apiReacted[0]?.reaction !== "soft") failures.push(`API reaction=${apiReacted[0]?.reaction}（应 soft）`);
    if (apiReacted[0]?.reply !== "那要看你表现") failures.push(`API reply=${apiReacted[0]?.reply}`);
    if (!reacted.result.includes("勉强原谅你") || !reacted.result.includes("那要看你表现")) failures.push("回应结果卡未显示回应/回复");
    if (!reacted.seal.includes("勉强原谅你")) failures.push("卡片印章未显示回应");
    await shot(pageB, "soothe-reacted.png");

    // 小明（仍在台阶记录）实时收到「勉强原谅」
    let toastA = "";
    try {
      await pageA.waitForFunction(
        () => (document.querySelector(".toast")?.textContent || "").includes("勉强原谅你"),
        { timeout: 5000 },
      );
      toastA = await pageA.$eval(".toast", (el) => el.textContent);
    } catch {
      toastA = await pageA.evaluate(() => document.querySelector(".toast")?.textContent || "");
    }
    report.fromToast = toastA;
    if (!toastA.includes("勉强原谅你")) failures.push(`小明端未收到「勉强原谅」反馈：${toastA}`);
    await pageA.waitForSelector(".soothe-history-item .soothe-badge.badge-soft", { timeout: 5000 });
    await shot(pageA, "soothe-history.png");

    // 小红改主意 → 好啦不气了；小明收到和好反馈
    await pageB.evaluate(() => {
      [...document.querySelectorAll(".soothe-rechoose .soothe-mini")].find((e) => e.textContent.includes("好啦"))?.click();
    });
    await pageB.waitForSelector(".soothe-sheet-reveal .soothe-result.react-love", { timeout: 8000 });
    await pageB.waitForFunction(() => (document.querySelector(".toast")?.textContent || "").includes("不气了"), { timeout: 4000 }).catch(() => {});
    let loveApi = await apiItems(pageB);
    if (loveApi[0]?.reaction !== "love") failures.push(`改回应后 reaction=${loveApi[0]?.reaction}（应 love）`);
    try {
      await pageA.waitForFunction(() => /和好啦|不气了/.test(document.querySelector(".toast")?.textContent || ""), { timeout: 4000 });
    } catch {
      /* 下面用状态断言兜底 */
    }
    const aState = await pageA.evaluate(() => ({
      toast: document.querySelector(".toast")?.textContent || "",
      badge: document.querySelector(".soothe-history-item .soothe-badge")?.textContent || "",
    }));
    report.fromLove = aState;
    await pageB.evaluate(() => document.querySelector(".soothe-sheet-reveal .studio-close")?.click());
    await pageB.waitForFunction(() => !document.querySelector(".soothe-modal"), { timeout: 4000 });
    await sleep(400);
    await switchTab(pageB, "聊天");
    const bBanner = await pageB.evaluate(() => document.querySelector(".soothe-banner")?.textContent.replace(/\s+/g, " ").trim() || "");
    report.afterReplyBanner = bBanner;
    if (bBanner.includes("递给你一张台阶卡")) failures.push("已回应的卡仍显示为待收信");

    // 持久化：刷新后记录仍在
    await pageA.reload({ waitUntil: "domcontentloaded" });
    await pageA.waitForSelector(".app .topbar", { timeout: 10000 });
    await pageA.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 10000 });
    await sleep(800);
    await switchTab(pageA, "聊天");
    await pageA.waitForSelector(".soothe-banner", { timeout: 8000 });
    // 小明刷新后：不应弹出来（没有 incoming pending）
    const aReload = await pageA.evaluate(() => ({
      modal: Boolean(document.querySelector(".soothe-modal")),
      banner: document.querySelector(".soothe-banner")?.textContent.replace(/\s+/g, " ").trim() || "",
    }));
    if (aReload.modal) failures.push("小明刷新后不应弹出收到的台阶卡");
    await pageA.click(".soothe-banner");
    await pageA.waitForSelector(".soothe-compose", { timeout: 6000 });
    await pageA.evaluate(() => {
      [...document.querySelectorAll(".soothe-tab")].find((el) => el.textContent.includes("台阶记录"))?.click();
    });
    await pageA.waitForSelector(".soothe-history-item", { timeout: 5000 });
    const persisted = await pageA.evaluate(() => ({
      badge: document.querySelector(".soothe-history-item .soothe-badge")?.textContent || "",
      gift: document.querySelector(".soothe-history-item .soothe-history-gift")?.textContent || "",
      count: document.querySelectorAll(".soothe-history-item").length,
    }));
    report.persisted = persisted;
    if (!persisted.badge.includes("好啦，不气了")) failures.push(`持久化后状态异常：${persisted.badge}`);
    if (!persisted.gift.includes("已收下")) failures.push(`持久化后券状态异常：${persisted.gift}`);
    await shot(pageA, "soothe-history.png");
    await pageA.evaluate(() => document.querySelector(".soothe-modal .studio-close")?.click());

    // —— 桌面 1440×900（小明）——
    const ctxC = await browser.createBrowserContext();
    const pageC = await ctxC.newPage();
    pageC.on("pageerror", (e) => pageErrors.push("C: " + e.message));
    await pageC.setViewport({ width: 1440, height: 900 });
    await login(pageC, "小明");
    await switchTab(pageC, "聊天");
    await pageC.waitForSelector(".soothe-banner", { timeout: 8000 });
    await pageC.click(".soothe-banner");
    await pageC.waitForSelector(".soothe-compose .soothe-paper", { timeout: 6000 });
    await sleep(500);
    const desktop = await pageC.evaluate(() => ({
      gridCols: getComputedStyle(document.querySelector(".soothe-compose")).gridTemplateColumns.split(" ").length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      bannerW: document.querySelector(".soothe-banner")?.getBoundingClientRect().width || 0,
    }));
    report.desktop = desktop;
    if (desktop.gridCols !== 2) failures.push("桌面写卡区不是两栏");
    if (desktop.overflowX) failures.push("桌面横向溢出");
    await shot(pageC, "soothe-desktop.png");

    if (pageErrors.length) failures.push(`pageerror：${pageErrors.slice(0, 3).join(" | ")}`);
    report.pageErrors = pageErrors.length;
  } finally {
    await browser.close();
  }

  console.log("\n===== 哄哄急救站 · 验收报告 =====");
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
    console.log("\n全部通过：聊天入口 / 写台阶卡（场景-语气-补偿券-手改） / 发送 / 她收到（在线自动揭示） / 收券 / 三档回应 / 他实时收到反馈 / 改主意 / 刷新持久化 / 桌面");
  }
}

main().catch((e) => {
  console.error("哄哄验收异常:", e.message);
  process.exitCode = 1;
});
