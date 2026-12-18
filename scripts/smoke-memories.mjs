// SPDX-License-Identifier: AGPL-3.0-only
import puppeteer from "puppeteer-core";
const BASE = "http://192.168.3.6:8088";
const browser = await puppeteer.launch({ executablePath: "/usr/local/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--window-size=1440,900"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".login-card", { timeout: 8000 });
  await page.type('.login-form input[type="text"]', "小明");
  await page.type('.login-form input[type="password"]', "test1234");
  await page.click('.login-form button[type="submit"]');
  await page.waitForSelector(".app .topbar", { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector(".pill")?.textContent.includes("已连接"), { timeout: 8000 });
  await page.evaluate(() => { [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("回忆"))?.click(); });
  await page.waitForSelector(".memories-page", { timeout: 8000 });
  await page.waitForSelector(".photo-card", { timeout: 8000 });
  await page.waitForSelector(".together-number", { timeout: 8000 });
  const info = {};
  info.photos = await page.evaluate(() => document.querySelectorAll(".photo-card").length);
  info.together = await page.evaluate(() => document.querySelector(".together-number")?.textContent);
  info.badges = await page.evaluate(() => document.querySelectorAll(".tabs .badge").length);
  for (const label of ["一起做的事", "日记"]) {
    await page.evaluate((text) => { [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes(text))?.click(); }, label);
    await new Promise((r) => setTimeout(r, 700));
  }
  info.diaries = await page.evaluate(() => document.querySelectorAll(".diary-card").length);
  await page.evaluate(() => { [...document.querySelectorAll(".section-tab")].find((el) => el.textContent.includes("一起做的事"))?.click(); });
  await new Promise((r) => setTimeout(r, 700));
  info.wishes = await page.evaluate(() => document.querySelectorAll(".wish-item").length);
  info.wishDone = await page.evaluate(() => document.body.textContent.includes("已完成 1 / 1"));
  await page.evaluate(() => { [...document.querySelectorAll(".tabs .tab")].find((el) => el.textContent.includes("聊天"))?.click(); });
  await new Promise((r) => setTimeout(r, 500));
  info.chatImages = await page.evaluate(() => document.querySelectorAll(".chat-image").length);
  info.pageErrors = errors;
  console.log(JSON.stringify(info, null, 2));
} finally { await browser.close(); }
