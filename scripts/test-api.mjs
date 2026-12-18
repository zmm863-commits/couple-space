// SPDX-License-Identifier: AGPL-3.0-only
// 正式后端 API + WebSocket 集成测试（本地开发用，需先启动 scripts/run-local-dev.sh）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.TEST_BASE || "http://127.0.0.1:3100";
const WS_BASE = BASE.replace(/^http/, "ws") + "/ws";
const envText = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
const env = Object.fromEntries(
  envText
    .split("\n")
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);

const results = [];
function ok(name, detail = "") {
  results.push({ name, pass: true, detail });
  console.log(`  ✓ ${name}${detail ? " — " + detail : ""}`);
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function api(pathname, { method = "GET", token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + pathname, { method, headers, body: payload });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

function connectWs(token) {
  const ws = new WebSocket(`${WS_BASE}?token=${encodeURIComponent(token)}`);
  const queue = [];
  const waiters = [];
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    for (let i = 0; i < waiters.length; i++) {
      if (waiters[i].predicate(msg)) {
        const w = waiters.splice(i, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
        return;
      }
    }
    queue.push(msg);
  });
  return {
    ws,
    open: () =>
      new Promise((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
      }),
    send: (msg) => ws.send(JSON.stringify(msg)),
    next(predicate = () => true, timeoutMs = 4000) {
      return new Promise((resolve, reject) => {
        const idx = queue.findIndex(predicate);
        if (idx >= 0) {
          const [m] = queue.splice(idx, 1);
          resolve(m);
          return;
        }
        const waiter = { predicate, resolve };
        waiter.timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error(`WS 等待超时: ${predicate}`));
        }, timeoutMs);
        waiters.push(waiter);
      });
    },
    close: () =>
      new Promise((resolve) => {
        if (ws.readyState === 3) return resolve();
        ws.once("close", resolve);
        ws.close();
      }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureUser(name, password) {
  const login = await api("/api/auth/login", { method: "POST", body: { name, password } });
  if (login.status === 200) return login.data;
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { name, password, inviteCode: env.INVITE_CODE },
  });
  assert(reg.status === 200, `注册 ${name} 失败: ${JSON.stringify(reg.data)}`);
  return reg.data;
}

async function main() {
  console.log("== 认证与用户");
  const status = await api("/api/auth/status");
  assert(status.status === 200, "auth/status 失败");
  ok("auth/status", JSON.stringify(status.data));
  const A = await ensureUser("小明", "test1234");
  const B = await ensureUser("小红", "test1234");
  ok("两个用户登录/注册成功");
  const third = await api("/api/auth/register", {
    method: "POST",
    body: { name: "第三人", password: "test1234", inviteCode: env.INVITE_CODE },
  });
  assert(third.status === 400, "第三个用户应被拒绝");
  ok("第三人注册被拒绝", third.data.error);
  const me = await api("/api/auth/me", { token: A.token });
  assert(me.data.partner?.name === "小红", "me.partner 应为小红");
  ok("auth/me 返回配对用户");

  console.log("== 媒体库");
  const media = await api("/api/media", { token: A.token });
  assert(media.status === 200 && Array.isArray(media.data.items), "媒体列表失败");
  const demo = media.data.items.find((m) => m.title === "demo") || media.data.items[0];
  assert(demo, "媒体库应至少有一部电影（demo）");
  ok("Jellyfin 媒体列表", `items=${media.data.items.length}，demo id=${demo.id}`);
  const poster = await fetch(`${BASE}/api/media/${demo.id}/image?token=${A.token}`);
  assert([200, 404].includes(poster.status), `海报代理异常 HTTP ${poster.status}`);
  ok("海报代理", `HTTP ${poster.status}${poster.status === 404 ? "（该条目无海报，属正常）" : ""}`);
  const stream = await fetch(`${BASE}/api/media/${demo.id}/stream?token=${A.token}`, {
    headers: { Range: "bytes=0-99" },
  });
  assert(stream.status === 206 || stream.status === 200, `媒体流失败 ${stream.status}`);
  const streamBytes = new Uint8Array(await stream.arrayBuffer());
  ok("媒体流代理", `HTTP ${stream.status}，首段 ${streamBytes.length} 字节`);

  console.log("== WebSocket 房间 / 弹幕 / 聊天");
  // 先让 A 连接并拿到 welcome，再连 B：避免两路 WS 同时握手时 B 先到成为房主（测试竞态）
  const wsA = connectWs(A.token);
  await wsA.open();
  const welcomeA = await wsA.next((m) => m.type === "welcome");
  const wsB = connectWs(B.token);
  await wsB.open();
  const welcomeB = await wsB.next((m) => m.type === "welcome");
  assert(welcomeA.user.id === A.user.id && welcomeB.user.id === B.user.id, "welcome 用户不匹配");
  ok("welcome", `online=${welcomeA.online.length}`);

  // 房主：A 先连上，应为房主
  assert(welcomeA.roomState.hostId === A.user.id, `房主应为 A，实际 ${welcomeA.roomState.hostId}`);
  const rev0 = welcomeA.roomState.revision;
  wsA.send({
    type: "room:command",
    commandId: "cmd-media",
    expectedRevision: rev0,
    action: "media",
    media: { id: demo.id, type: demo.type, title: demo.title, artist: demo.artist, durationMs: demo.durationMs },
  });
  const stateA = await wsA.next((m) => m.type === "room:state" && m.revision === rev0 + 1);
  const stateB = await wsB.next((m) => m.type === "room:state" && m.revision === rev0 + 1);
  assert(stateA.mediaId === demo.id && stateB.mediaId === demo.id, "媒体选择广播失败");
  ok("选择媒体（房主）", `revision=${stateA.revision}，title=${stateA.mediaTitle}`);
  await wsA.next((m) => m.type === "danmaku:history");
  await wsB.next((m) => m.type === "danmaku:history");

  wsA.send({ type: "room:command", commandId: "cmd-play", expectedRevision: stateA.revision, action: "play" });
  const playA = await wsA.next((m) => m.type === "room:state" && m.revision === stateA.revision + 1);
  const playB = await wsB.next((m) => m.type === "room:state" && m.revision === stateA.revision + 1);
  assert(playA.playing && playB.playing, "播放状态未广播");
  ok("播放（房主）", `positionMs=${Math.round(playA.positionMs)}`);

  wsB.send({ type: "room:command", commandId: "illegal", expectedRevision: playA.revision, action: "pause" });
  const notHost = await wsB.next((m) => m.type === "room:error");
  assert(notHost.code === "NOT_HOST", "跟随者控制应被拒绝");
  ok("跟随者控制被拒绝", notHost.code);

  wsA.send({ type: "room:command", commandId: "cmd-seek", expectedRevision: playA.revision, action: "seek", positionMs: 5000 });
  const seekA = await wsA.next((m) => m.type === "room:state" && m.revision === playA.revision + 1);
  const seekB = await wsB.next((m) => m.type === "room:state" && m.revision === playA.revision + 1);
  assert(Math.abs(seekA.positionMs - 5000) < 800 && Math.abs(seekB.positionMs - 5000) < 800, "seek 未同步");
  ok("seek 同步", `A=${Math.round(seekA.positionMs)} B=${Math.round(seekB.positionMs)}`);

  wsA.send({ type: "danmaku:send", text: "一起看呀", positionMs: 5200, color: "#ffd166" });
  const dmA = await wsA.next((m) => m.type === "danmaku:new");
  const dmB = await wsB.next((m) => m.type === "danmaku:new");
  assert(dmA.item.text === "一起看呀" && dmB.item.text === "一起看呀", "弹幕广播失败");
  wsB.send({ type: "danmaku:send", text: "好呀好呀", positionMs: 5600 });
  const dm2 = await wsA.next((m) => m.type === "danmaku:new" && m.item.text === "好呀好呀");
  assert(dm2.item.authorName === "小红", "弹幕作者不对");
  wsB.send({ type: "danmaku:send", text: "   ", positionMs: 5600 });
  const dmErr = await wsB.next((m) => m.type === "room:error");
  assert(dmErr.code === "INVALID_DANMAKU", "空弹幕应被拒绝");
  ok("弹幕发送/广播/校验", `共 ${2} 条`);
  wsB.send({ type: "danmaku:history", mediaId: demo.id });
  const history = await wsB.next((m) => m.type === "danmaku:history");
  assert(history.items.length >= 2, "弹幕历史不足");
  ok("弹幕历史", `${history.items.length} 条`);

  wsB.send({ type: "chat:send", text: "今晚看什么？" });
  const chatA = await wsA.next((m) => m.type === "chat:new");
  assert(chatA.message.text === "今晚看什么？" && chatA.message.authorName === "小红", "聊天广播失败");
  ok("聊天实时广播", chatA.message.text);
  const chatHistory = await api("/api/chat", { token: A.token });
  assert(chatHistory.data.items.some((m) => m.text === "今晚看什么？"), "聊天历史缺失");
  ok("聊天历史", `${chatHistory.data.items.length} 条`);

  // 上传图片
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
    "base64",
  );
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "pixel.png");
  const uploaded = await api("/api/upload", { method: "POST", token: A.token, form });
  assert(uploaded.status === 200 && uploaded.data.url?.startsWith("/uploads/"), "上传失败");
  const uploadRes = await fetch(`${BASE}${uploaded.data.url}?token=${A.token}`);
  assert(uploadRes.ok, "上传文件访问失败");
  ok("图片上传与访问", uploaded.data.url);
  wsA.send({ type: "chat:send", kind: "image", attachment: uploaded.data.url, text: "" });
  const imageMsg = await wsB.next((m) => m.type === "chat:new" && m.message.kind === "image");
  assert(imageMsg.message.attachment === uploaded.data.url, "图片消息广播失败");
  ok("图片消息广播");

  console.log("== 游戏");
  wsA.send({ type: "game:action", game: "gomoku", action: "start" });
  const g1 = await wsA.next((m) => m.type === "game:state" && m.state?.game === "gomoku");
  await wsB.next((m) => m.type === "game:state" && m.state?.game === "gomoku");
  assert(g1.state.turn === 1, "五子棋初始回合应为 1");
  wsA.send({ type: "game:action", game: "gomoku", action: "move", row: 7, col: 7 });
  const g2 = await wsB.next((m) => m.type === "game:state" && m.state?.board?.[7]?.[7] === 1);
  assert(g2.state.turn === 2, "轮到玩家 2");
  wsB.send({ type: "game:action", game: "gomoku", action: "move", row: 7, col: 8 });
  await wsA.next((m) => m.type === "game:state" && m.state?.board?.[7]?.[8] === 2);
  wsB.send({ type: "game:action", game: "gomoku", action: "move", row: 8, col: 8 });
  const moveErr = await wsB.next((m) => m.type === "room:error");
  assert(moveErr.code === "GAME_ERROR", "抢下应被拒绝");
  ok("五子棋落子/轮次校验");

  wsA.send({ type: "game:action", game: "quiz", action: "start" });
  const quizA = await wsA.next((m) => m.type === "game:state" && m.state?.game === "quiz");
  const answers = quizA.state.questions.map((_, i) => `答案${i}`);
  wsA.send({ type: "game:action", game: "quiz", action: "answer", answers });
  const quizA2 = await wsA.next((m) => m.type === "game:state" && m.state?.submitted?.length === 1);
  const quizB2 = await wsB.next((m) => m.type === "game:state" && m.state?.submitted?.length === 1);
  assert(quizA2.state.revealed === false && quizB2.state.answers?.[B.user.id] !== undefined, "未揭晓时不应泄露对方答案");
  assert(Object.keys(quizB2.state.answers || {}).length === 1, "未揭晓时应只包含自己的答案");
  wsB.send({ type: "game:action", game: "quiz", action: "answer", answers });
  const quizDone = await wsA.next((m) => m.type === "game:state" && m.state?.revealed === true);
  assert(quizDone.state.score === 8, "相同答案应得 8 分");
  ok("默契问答（隐藏答案 → 揭晓计分）", `score=${quizDone.state.score}`);

  console.log("== 下载与 RSS");
  const magnet =
    "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337";
  const added = await api("/api/downloads", { method: "POST", token: A.token, body: { source: magnet, mediaType: "movie" } });
  assert(added.status === 200 && added.data.ok, `添加磁力失败: ${JSON.stringify(added.data)}`);
  await sleep(2500);
  const downloads = await api("/api/downloads", { token: A.token });
  const task = downloads.data.items.find((t) => t.hash === "08ada5a7a6183aae1e09d831df6748d566095a10" || /Sintel/i.test(t.name || ""));
  assert(task, "qBittorrent 任务未同步到下载列表");
  ok("添加磁力并同步任务", `name=${task.name} status=${task.status} progress=${Math.round((task.progress || 0) * 100)}%`);

  const rule = await api("/api/rss-rules", {
    method: "POST",
    token: A.token,
    body: { name: "测试规则", feedUrl: "https://example.com/feed.xml", keywords: "测试", mediaType: "movie" },
  });
  assert(rule.status === 200 && rule.data.item?.id, "创建 RSS 规则失败");
  const rules = await api("/api/rss-rules", { token: A.token });
  assert(rules.data.items.some((r) => r.id === rule.data.item.id), "RSS 规则列表缺失");
  const delRule = await api(`/api/rss-rules/${rule.data.item.id}`, { method: "DELETE", token: A.token });
  assert(delRule.status === 200, "删除 RSS 规则失败");
  ok("RSS 规则增删查");

  const exportRes = await api("/api/export", { token: A.token });
  assert(exportRes.status === 200 && Array.isArray(exportRes.data.messages), "导出失败");
  ok("数据导出", `messages=${exportRes.data.messages.length} danmaku=${exportRes.data.danmaku.length}`);

  // 清理游戏状态
  wsA.send({ type: "game:action", game: "none", action: "close" });
  await sleep(200);
  await wsA.close();
  await wsB.close();

  console.log(`\n全部通过：${results.length} 项`);
  console.log(JSON.stringify({ passed: results.length, A: A.user, B: B.user }, null, 2));
}

main().catch((err) => {
  console.error("\n测试失败:", err.message);
  process.exit(1);
});
