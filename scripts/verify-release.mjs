// SPDX-License-Identifier: AGPL-3.0-only
// 开源发布校验（周期 018）：
//  1) 本地：仓库跟踪文件不含真实密钥（.env / 隧道凭证 / 数据库口令 / 邀请码）；APK 内嵌 LICENSE、源代码链接与「服务器地址」字段；
//  2) 线上：登录页含「AGPL-3.0-only · 源代码」与「许可证」链接，/LICENSE 返回 AGPL 全文，登录页无 pageerror；
//  3) GitHub（可 SKIP_GITHUB=1 跳过）：仓库公开、许可证识别为 AGPL-3.0、Release tag 与附件（APK/LICENSE/SHA256SUMS）存在，
//     下载附件与本地产物逐字节/哈希一致，README 含仓库与 Release 链接。
// 用法：node scripts/verify-release.mjs（发布前：SKIP_GITHUB=1 node scripts/verify-release.mjs）
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = process.env.REPO || "zmm863-commits/couple-space";
const TAG = process.env.TAG || "v1.1.0";
const BASE = (process.env.TEST_BASE || "https://couple.ppcat.online").replace(/\/$/, "");
const SKIP_GITHUB = process.env.SKIP_GITHUB === "1";
const APK = path.join(ROOT, "dist", "双人小窝-Android-debug.apk");
const APK_ASSET_NAME = process.env.APK_ASSET || "couple-space-v1.1.0-android.apk";
const REPORT_PATH = path.join(ROOT, "docs", "发布校验报告.json");
const CHROME = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";
const failures = [];
const report = { repo: REPO, tag: TAG, base: BASE, skipGithub: SKIP_GITHUB, checks: {}, failures, finishedAt: "" };

function check(name, ok, detail = "") {
  report.checks[name] = { ok: Boolean(ok), detail: String(detail).slice(0, 300) };
  if (!ok) failures.push(`${name}: ${detail}`.slice(0, 300));
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? " — " + String(detail).slice(0, 160) : ""}`);
  return ok;
}
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
// 大附件 / raw 下载走 curl（强制 IPv4、自动重定向与重试），避免容器内 IPv6 优先或网络抖动导致的 fetch failed
const downloadBuf = (url, timeoutMs = 240000) => new Promise((resolve, reject) => {
  execFile("curl", ["-4", "-sS", "-L", "--retry", "3", "--retry-delay", "2", "-m", String(Math.max(30, Math.round(timeoutMs / 1000))), url], { encoding: "buffer", maxBuffer: 512 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});
const gitFiles = () => execFileSync("git", ["-C", ROOT, "ls-files", "-z"], { maxBuffer: 64 * 1024 * 1024 }).toString().split("\0").filter(Boolean);
const unzipList = () => execFileSync("unzip", ["-Z1", APK], { maxBuffer: 64 * 1024 * 1024 }).toString().split("\n").filter(Boolean);
const unzipFile = (name) => execFileSync("unzip", ["-p", APK, name], { maxBuffer: 128 * 1024 * 1024 });

function readEnv() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const i = t.indexOf("=");
      env[t.slice(0, i).trim()] = t.slice(i + 1).trim();
    }
  } catch {
    /* 忽略 */
  }
  return env;
}

async function checkLocal() {
  // 1) 跟踪文件脱敏
  const tracked = gitFiles();
  check("仓库未跟踪 .env", !tracked.some((f) => f === ".env" || f.endsWith("/.env")), tracked.filter((f) => f.endsWith(".env")).join(","));
  check("仓库未跟踪 cloudflared 凭证 JSON", !tracked.some((f) => /deploy\/cloudflared\/.*\.json$/.test(f)), tracked.filter((f) => /deploy\/cloudflared\/.*\.json$/.test(f)).join(","));
  const env = readEnv();
  const secretKeys = ["POSTGRES_PASSWORD", "INVITE_CODE", "JELLYFIN_API_KEY", "JELLYFIN_ADMIN_PASSWORD", "QB_PASSWORD", "VAPID_PRIVATE_KEY"];
  const textFiles = tracked.filter((f) => !/\.(png|jpe?g|webp|gif|mp4|webm|mp3|apk|pdf|zip|ico|woff2?)$/i.test(f));
  const leaked = [];
  for (const f of textFiles) {
    let s;
    try {
      if (fs.statSync(path.join(ROOT, f)).size > 4 * 1024 * 1024) continue;
      s = fs.readFileSync(path.join(ROOT, f), "utf8");
    } catch {
      continue;
    }
    for (const k of secretKeys) {
      const v = env[k];
      if (v && v.length >= 6 && s.includes(v)) leaked.push(`${f}:${k}`);
    }
  }
  check("跟踪文件不含 .env 中的真实密钥/口令/邀请码", leaked.length === 0, leaked.slice(0, 6).join(", "));
  try {
    const tunnelJson = fs.readdirSync(path.join(ROOT, "deploy/cloudflared")).filter((f) => f.endsWith(".json"));
    for (const jf of tunnelJson) {
      const sec = JSON.parse(fs.readFileSync(path.join(ROOT, "deploy/cloudflared", jf), "utf8")).TunnelSecret;
      if (sec && textFiles.some((f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8").includes(sec); } catch { return false; } })) leaked.push(`TunnelSecret:${jf}`);
    }
    check("跟踪文件不含 Cloudflare 隧道密钥", !leaked.some((x) => x.startsWith("TunnelSecret")), leaked.filter((x) => x.startsWith("TunnelSecret")).join(","));
  } catch {
    /* 无本地隧道凭证时跳过 */
  }

  // 2) APK
  const apkBuf = fs.readFileSync(APK);
  report.checks.apk = { size: apkBuf.length, sha256: sha256(apkBuf) };
  const entries = unzipList();
  check("APK 内嵌 LICENSE", entries.includes("assets/public/LICENSE"));
  const jsName = entries.find((e) => /^assets\/public\/assets\/index-.*\.js$/.test(e));
  check("APK 内嵌前端 JS", Boolean(jsName), jsName || "missing");
  if (jsName) {
    const js = unzipFile(jsName).toString("utf8");
    check("APK JS 含源代码链接", js.includes(`github.com/${REPO}`), `github.com/${REPO}`);
    check("APK JS 含 AGPL 标识", js.includes("AGPL-3.0-only"));
    check("APK 登录页含「服务器地址」设置", js.includes("服务器地址") && js.includes("couple_api_base"));
    check("APK JS 含许可证链接", js.includes('"/LICENSE"') || js.includes("'/LICENSE'"));
  }
  check("APK 内嵌 LICENSE 为 AGPL 全文", unzipFile("assets/public/LICENSE").toString("utf8").includes("GNU AFFERO GENERAL PUBLIC LICENSE"));

  // 3) README
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  check("README 含仓库地址", readme.includes(`https://github.com/${REPO}`));
  check("README 含 Release 链接", readme.includes(`https://github.com/${REPO}/releases`));
  check("README 含 AGPL-3.0-only 声明", readme.includes("AGPL-3.0-only"));
}

async function checkSite() {
  // /LICENSE
  const lic = await fetch(`${BASE}/LICENSE`, { signal: AbortSignal.timeout(20000) }).catch(() => null);
  const licText = lic ? await lic.text().catch(() => "") : "";
  check("线上 /LICENSE 可访问（200）", lic?.status === 200, `HTTP ${lic?.status || "ERR"}`);
  check("线上 /LICENSE 为 AGPL-3.0 全文", /GNU AFFERO GENERAL PUBLIC LICENSE/.test(licText) && /Version 3, 19 November 2007/.test(licText));

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(e.message));
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector(".login-card", { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 600));
    const info = await page.evaluate(() => ({
      links: [...document.querySelectorAll(".login-legal a")].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute("href") })),
      hasServerField: Boolean(document.querySelector(".login-server input")),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    report.checks.loginLinks = info.links;
    check("登录页含「AGPL-3.0-only · 源代码」链接", info.links.some((l) => l.href === `https://github.com/${REPO}` && /源代码/.test(l.text)), JSON.stringify(info.links));
    check("登录页含「许可证」链接指向 /LICENSE", info.links.some((l) => l.href === "/LICENSE" && /许可/.test(l.text)), JSON.stringify(info.links));
    check("Web 登录页不显示原生「服务器地址」字段", info.hasServerField === false);
    check("登录页无横向溢出", info.overflowX === false);
    check("登录页无 pageerror", errs.length === 0, errs.slice(0, 2).join(" | "));
  } finally {
    await browser.close();
  }
}

async function checkGithub() {
  const api = async (url, opts = {}) => {
    const { timeoutMs = 30000, retries = 3, ...rest } = opts;
    let lastErr;
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      try {
        return await fetch(url, { headers: { "User-Agent": "couple-space-release-check" }, signal: AbortSignal.timeout(timeoutMs), ...rest });
      } catch (err) {
        lastErr = err;
        if (attempt < retries) await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    throw lastErr;
  };
  const repoRes = await api(`https://api.github.com/repos/${REPO}`);
  const repo = await repoRes.json().catch(() => ({}));
  check("GitHub 仓库公开可访问", repoRes.status === 200 && repo.private === false, repoRes.status === 200 ? `private=${repo.private}` : repo.message || repoRes.status);
  check("GitHub 许可证识别为 AGPL-3.0", (repo.license?.spdx_id || "") === "AGPL-3.0", repo.license?.spdx_id || "none");
  check("GitHub 默认分支存在", Boolean(repo.default_branch), repo.default_branch || "");
  report.checks.repo = { html_url: repo.html_url, description: repo.description, license: repo.license?.spdx_id, stars: repo.stargazers_count, default_branch: repo.default_branch };

  const tagRes = await api(`https://api.github.com/repos/${REPO}/git/ref/tags/${TAG}`);
  check(`Tag ${TAG} 存在`, tagRes.status === 200, String(tagRes.status));

  const relRes = await api(`https://api.github.com/repos/${REPO}/releases/tags/${TAG}`);
  const rel = await relRes.json().catch(() => ({}));
  check(`GitHub Release ${TAG} 存在且已发布`, relRes.status === 200 && !rel.draft, relRes.status === 200 ? `name=${rel.name}` : rel.message || relRes.status);
  const assets = rel.assets || [];
  const assetNames = assets.map((a) => a.name);
  report.checks.release = { tag: rel.tag_name, name: rel.name, html_url: rel.html_url, assets: assetNames, published_at: rel.published_at };
  check("Release 含 APK 附件", assetNames.some((n) => n.endsWith(".apk")), assetNames.join(","));
  check("Release 含 LICENSE 附件", assetNames.includes("LICENSE"));
  check("Release 含 SHA256SUMS.txt", assetNames.includes("SHA256SUMS.txt"));
  const apkAsset = assets.find((a) => a.name === APK_ASSET_NAME) || assets.find((a) => a.name.endsWith(".apk"));
  if (apkAsset) {
    const buf = await downloadBuf(apkAsset.browser_download_url, 600000);
    const localBuf = fs.readFileSync(APK);
    report.checks.apkAsset = { name: apkAsset.name, size: buf.length, sha256: sha256(buf) };
    check("Release APK 与本地 APK 字节一致（大小）", buf.length === localBuf.length, `${buf.length} vs ${localBuf.length}`);
    check("Release APK 与本地 APK 字节一致（sha256）", sha256(buf) === sha256(localBuf), sha256(buf).slice(0, 16));
    check("Release APK 大小与 API 声明一致", buf.length === apkAsset.size, `${buf.length} vs ${apkAsset.size}`);
  }
  const licAsset = assets.find((a) => a.name === "LICENSE");
  if (licAsset) {
    const buf = await downloadBuf(licAsset.browser_download_url, 180000);
    check("Release LICENSE 与仓库 LICENSE 一致", buf.equals(fs.readFileSync(path.join(ROOT, "LICENSE"))));
  }
  const sumsAsset = assets.find((a) => a.name === "SHA256SUMS.txt");
  if (sumsAsset && apkAsset) {
    const txt = (await downloadBuf(sumsAsset.browser_download_url, 120000)).toString("utf8");
    const localSha = sha256(fs.readFileSync(APK));
    check("SHA256SUMS.txt 含 APK 的 sha256", txt.includes(localSha), localSha.slice(0, 16));
  }
  let readme = "";
  try { readme = (await downloadBuf(`https://raw.githubusercontent.com/${REPO}/${TAG}/README.md`, 90000)).toString("utf8"); } catch { /* 读取失败按空处理 */ }
  check("Release 对应 tag 的 README 可读取", readme.length > 0);
  check("README（tag）含 Release 与仓库链接", readme.includes(`https://github.com/${REPO}`) && readme.includes(`https://github.com/${REPO}/releases`));
  let tagLicense = "";
  try { tagLicense = (await downloadBuf(`https://raw.githubusercontent.com/${REPO}/${TAG}/LICENSE`, 90000)).toString("utf8"); } catch { /* 读取失败按空处理 */ }
  check("仓库 tag 内含 LICENSE", /GNU AFFERO GENERAL PUBLIC LICENSE/.test(tagLicense));
  const pageRes = await api(`https://github.com/${REPO}`);
  check("GitHub 仓库网页可公开访问（200）", pageRes.status === 200, String(pageRes.status));
}

const started = Date.now();
try {
  await checkLocal();
  await checkSite();
  if (!SKIP_GITHUB) await checkGithub();
  else console.log("（SKIP_GITHUB=1：跳过 GitHub 仓库/Release 校验）");
} catch (err) {
  failures.push(`校验异常：${String(err.stack || err).slice(0, 300)}`);
  console.error("校验异常：", err.message);
}
report.finishedAt = new Date().toISOString();
report.durationSec = Math.round((Date.now() - started) / 1000);
fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
console.log("\n===== 发布校验 =====");
console.log(JSON.stringify({ checks: Object.keys(report.checks).length, failures: failures.length, report: REPORT_PATH }, null, 0));
if (failures.length) {
  console.log("FAILURES:");
  for (const f of failures) console.log(" -", f);
  process.exitCode = 1;
} else {
  console.log("全部通过：本地脱敏/APK 内嵌、线上登录页链接与 /LICENSE、GitHub 仓库与 Release 附件一致");
}
