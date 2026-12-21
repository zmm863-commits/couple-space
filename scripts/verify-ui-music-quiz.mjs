// SPDX-License-Identifier: AGPL-3.0-only
// 补充验收：一起听音乐同步 + 默契问答完整流程（需已注册测试用户小明/小红）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const BASE = process.env.TEST_BASE || "http://192.168.3.6:8088";
const SHOTS = path.join(ROOT, "docs", "screenshots");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const launch = () =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--autoplay-policy=no-user-gesture-required",
      "--window-size=1440,900",
    ],
  });

async function login(page, name) {
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 8000 });
  await page.type('.login-form input[type="text"]', name);
  await page.type('.login-form input[type="password"]', "test1234");
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), {
    timeout: 8000,
  });
}

async function clickTab(page, label) {
  await page.evaluate((text) => {
    [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes(text))?.click();
  }, label);
  await sleep(400);
}

const browserA = await launch();
const browserB = await launch();
try {
  const host = await browserA.newPage();
  const follower = await browserB.newPage();
  await host.setViewport({ width: 1440, height: 900 });
  await follower.setViewport({ width: 1440, height: 900 });
  await login(host, "小明");
  await login(follower, "小红");

  // —— 一起听 ——
  await clickTab(host, "一起听");
  await host.waitForFunction(
    () => [...document.querySelectorAll(".media-item")].some((el) => el.textContent.includes("test-tone")),
    { timeout: 10000 },
  );
  await host.evaluate(() => {
    [...document.querySelectorAll(".media-item")].find((el) => el.textContent.includes("test-tone"))?.click();
  });
  await host.waitForSelector(".music-stage audio", { timeout: 8000 });
  await sleep(500);
  await host.click(".controls .btn.primary");
  await sleep(1500);
  // 跟随端可能被浏览器自动播放策略拦截，需要一次用户手势（点击「点一下继续播放」）
  const followerGesture = await follower.$(".gesture-cover");
  if (followerGesture) {
    console.log("跟随端出现手势解锁按钮，模拟用户点击");
    await followerGesture.click();
  }
  await sleep(2000);
  const hostAudio = await host.evaluate(() => {
    const a = document.querySelector("audio");
    return { time: Number(a.currentTime.toFixed(2)), paused: a.paused };
  });
  const followerAudio = await follower.evaluate(() => {
    const a = document.querySelector("audio");
    return a ? { time: Number(a.currentTime.toFixed(2)), paused: a.paused } : null;
  });
  console.log("一起听状态:", { hostAudio, followerAudio });
  if (!hostAudio || hostAudio.paused) throw new Error("音乐未播放");
  if (!followerAudio || followerAudio.paused) throw new Error("跟随端音乐未播放");
  if (Math.abs(hostAudio.time - followerAudio.time) > 1.2) {
    throw new Error(`音乐播放不同步: ${hostAudio.time} vs ${followerAudio.time}`);
  }
  await sleep(300);
  await host.screenshot({ path: path.join(SHOTS, "full-music.png") });

  // —— 默契问答 ——
  await clickTab(host, "游戏");
  await clickTab(follower, "游戏");
  await host.waitForSelector(".game-card .btn", { timeout: 8000 });
  await follower.waitForSelector(".game-card .btn", { timeout: 8000 });
  await host.evaluate(() => {
    [...document.querySelectorAll(".game-card .btn")].find((b) => b.textContent.includes("开始问答"))?.click();
  });
  await host.waitForSelector(".quiz-question", { timeout: 5000 });
  await follower.waitForSelector(".quiz-question", { timeout: 5000 });

  const answer = async (page) => {
    const inputs = await page.$$(".quiz-question input");
    for (let i = 0; i < inputs.length; i++) {
      await inputs[i].type(`默契答案${i + 1}`);
    }
    await page.evaluate(() => {
      [...document.querySelectorAll(".btn")].find((b) => b.textContent.includes("提交答案"))?.click();
    });
  };
  await answer(host);
  await host.waitForFunction(() => document.body.textContent.includes("等待"), { timeout: 4000 });
  await answer(follower);
  await host.waitForSelector(".quiz-score", { timeout: 5000 });
  const scoreText = await host.evaluate(() => document.querySelector(".quiz-score")?.textContent || "");
  console.log("问答结果:", scoreText.replace(/\s+/g, " ").trim());
  if (!scoreText.includes("8")) throw new Error(`默契问答得分异常: ${scoreText}`);
  await sleep(400);
  await host.screenshot({ path: path.join(SHOTS, "full-quiz.png") });

  // 关闭游戏
  await follower.evaluate(() => {
    [...document.querySelectorAll(".btn")].find((b) => b.textContent.includes("返回游戏列表"))?.click();
  });
  await sleep(400);
  console.log("\n一起听 + 默契问答 UI 验收通过");
} finally {
  await browserA.close();
  await browserB.close();
}
