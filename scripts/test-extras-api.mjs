// SPDX-License-Identifier: AGPL-3.0-only
// Phase 3 API 测试：时间胶囊 / 每日一问 / 活动卡 / 爱情树 / 相册收藏与视频 / Web Push 订阅 / 导出
import WebSocket from "ws";

const BASE = process.env.TEST_BASE || "http://192.168.3.6:8088";
const WS_BASE = BASE.replace(/^http/, "ws") + "/ws";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

function ok(name, detail = "") {
  results.push({ name, pass: true });
  console.log(`  ✓ ${name}${detail ? " — " + detail : ""}`);
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function api(pathname, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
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
    open: () =>
      new Promise((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
      }),
    next(predicate = () => true, timeoutMs = 6000) {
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
          reject(new Error("WS 等待超时"));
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

async function login(name) {
  const res = await api("/api/auth/login", {
    method: "POST",
    body: { name, password: process.env.TEST_PASSWORD || "test1234" },
  });
  assert(res.status === 200, `登录 ${name} 失败`);
  return res.data;
}

async function main() {
  const A = await login("小明");
  const B = await login("小红");
  const wsA = connectWs(A.token);
  await wsA.open();
  await wsA.next((m) => m.type === "welcome");
  ok("WS 已连接");

  console.log("== 时间胶囊");
  const badPast = await api("/api/capsules", {
    method: "POST",
    token: A.token,
    body: { title: "测试", content: "过去时间", unlockAt: new Date(Date.now() - 60000).toISOString() },
  });
  assert(badPast.status === 400, "过去的解锁时间应 400");
  ok("过去解锁时间被拒绝（400）");

  const cap = await api("/api/capsules", {
    method: "POST",
    token: A.token,
    body: {
      title: "API 测试胶囊",
      content: "只有作者现在能看到",
      unlockAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    },
  });
  assert(cap.status === 200 && cap.data.item?.content, "创建胶囊失败");
  const capsuleId = cap.data.item.id;
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "capsules");
  ok("POST /api/capsules + 广播");

  const listA = await api("/api/capsules", { token: A.token });
  const listB = await api("/api/capsules", { token: B.token });
  const mineA = listA.data.items.find((c) => String(c.id) === String(capsuleId));
  const mineB = listB.data.items.find((c) => String(c.id) === String(capsuleId));
  assert(mineA && mineA.content === "只有作者现在能看到" && mineA.locked === false, "作者应可见内容");
  assert(mineB && mineB.locked === true && mineB.content === null, "对方在解锁前不应看到内容");
  ok("对方解锁前看不到内容（locked=true, content=null）");

  const forbidDel = await api(`/api/capsules/${capsuleId}`, { method: "DELETE", token: B.token });
  assert(forbidDel.status === 403, "非作者删除胶囊应 403");
  ok("非作者不能删除胶囊（403）");
  const del = await api(`/api/capsules/${capsuleId}`, { method: "DELETE", token: A.token });
  assert(del.status === 200, "删除胶囊失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "capsules");
  ok("DELETE /api/capsules + 广播");

  console.log("== 每日一问");
  const today = await api("/api/daily-question", { token: A.token });
  assert(today.status === 200 && today.data.question, "获取今日问题失败");
  assert(today.data.myAnswer, "应已有今日回答（来自 UI 测试）");
  assert(today.data.partnerAnswer, "自方已答时应能看到对方答案");
  ok("GET /api/daily-question", `今日问题：${today.data.question.slice(0, 12)}…`);

  const update = await api("/api/daily-question", {
    method: "POST",
    token: A.token,
    body: { answer: "今天完成了新功能，很开心。API 修改" },
  });
  assert(update.status === 200 && update.data.myAnswer.includes("API 修改"), "修改答案失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "daily");
  ok("POST /api/daily-question 修改答案 + 广播");

  const seenByB = await api("/api/daily-question", { token: B.token });
  assert(seenByB.data.partnerAnswer?.includes("API 修改"), "对方看不到修改后的答案");
  ok("对方已答时能看到修改后的答案");

  const emptyAnswer = await api("/api/daily-question", {
    method: "POST",
    token: A.token,
    body: { answer: "   " },
  });
  assert(emptyAnswer.status === 400, "空答案应 400");
  ok("空答案校验（400）");

  const history = await api("/api/daily-questions/history?limit=5", { token: A.token });
  assert(history.status === 200 && history.data.items.length >= 1, "历史为空");
  assert(history.data.items[0].myAnswer && history.data.items[0].partnerAnswer, "历史应包含双方答案");
  ok("GET /api/daily-questions/history", `共 ${history.data.items.length} 条`);

  console.log("== 抽活动卡");
  const overview = await api("/api/activities", { token: A.token });
  assert(overview.status === 200, "获取卡池失败");
  assert(overview.data.decks.home.cards.length === 12 && overview.data.decks.outdoor.cards.length === 12, "卡池数量不对");
  ok("卡池：宅家 12 张 / 出门 12 张");

  const badPile = await api("/api/activities/draw", { method: "POST", token: A.token, body: { pile: "space" } });
  assert(badPile.status === 400, "非法卡堆应 400");
  ok("非法卡堆校验（400）");

  const draw = await api("/api/activities/draw", { method: "POST", token: A.token, body: { pile: "outdoor" } });
  assert(draw.status === 200 && draw.data.card?.title && draw.data.draw?.id, "抽卡失败（outside）".replace("outside", "outdoor"));
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "activities");
  ok("POST /api/activities/draw", `抽到：${draw.data.card.title}`);

  const fav = await api(`/api/activities/${draw.data.draw.id}`, {
    method: "PATCH",
    token: B.token,
    body: { favorite: true },
  });
  assert(fav.status === 200 && fav.data.item.favorite === true, "收藏失败（对方也应可收藏）");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "activities");
  ok("PATCH /api/activities/:id 收藏（任意一方可收藏）");

  const forbidDelDraw = await api(`/api/activities/${draw.data.draw.id}`, {
    method: "DELETE",
    token: B.token,
  });
  assert(forbidDelDraw.status === 404, "非抽卡人删除应 404");
  ok("非抽卡人不能删除记录（404）");
  const delDraw = await api(`/api/activities/${draw.data.draw.id}`, {
    method: "DELETE",
    token: A.token,
  });
  assert(delDraw.status === 200, "删除抽卡记录失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "activities");
  ok("DELETE /api/activities/:id + 广播");

  console.log("== 爱情树");
  const tree = await api("/api/love-tree", { token: A.token });
  assert(tree.status === 200, "获取爱情树失败");
  assert(tree.data.growth === 16 && tree.data.days === 1, `当前成长值/天数异常: ${tree.data.growth}/${tree.data.days}`);
  assert(tree.data.wateredByMeToday === true && tree.data.waterersToday.length === 2, "今日浇水状态不对");
  ok("GET /api/love-tree", `growth=${tree.data.growth} 阶段=${tree.data.stage.name} 浇水=${tree.data.waterCount} 次`);

  const dupWater = await api("/api/love-tree/water", { method: "POST", token: A.token });
  assert(dupWater.status === 400, "重复浇水应 400");
  ok("同一天重复浇水被拒绝（400）");

  console.log("== 相册增强");
  const photos = await api("/api/photos", { token: A.token });
  assert(photos.status === 200 && photos.data.items.length >= 2, "相册照片不足");
  const videoPhoto = photos.data.items.find((p) => p.mediaType === "video");
  const imagePhoto = photos.data.items.find((p) => p.mediaType === "image");
  assert(videoPhoto && imagePhoto, "应同时存在图片与视频记录");
  ok("相册同时包含图片与视频", `图片 mediaType=image，视频 ${videoPhoto.url.split("/").pop()}`);

  const favPhoto = await api(`/api/photos/${imagePhoto.id}`, {
    method: "PATCH",
    token: B.token,
    body: { favorite: !imagePhoto.favorite },
  });
  assert(favPhoto.status === 200 && favPhoto.data.photo.favorite === !imagePhoto.favorite, "照片收藏切换失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "photos");
  ok("PATCH /api/photos/:id 收藏切换 + 广播");

  console.log("== Web Push");
  const key = await api("/api/push/public-key", { token: A.token });
  assert(key.status === 200 && key.data.enabled === true && key.data.publicKey.length > 60, "VAPID 未启用");
  ok("GET /api/push/public-key", `公钥长度 ${key.data.publicKey.length}`);

  const fakeSub = {
    endpoint: "https://example.com/fake-push-endpoint-" + Date.now(),
    keys: {
      p256dh:
        "BElfakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefakefake",
      auth: "fakeauthfakeauth",
    },
  };
  const sub = await api("/api/push/subscribe", {
    method: "POST",
    token: A.token,
    body: { subscription: fakeSub },
  });
  assert(sub.status === 200 && sub.data.ok, "订阅保存失败");
  ok("POST /api/push/subscribe");

  const testPush = await api("/api/push/test", { method: "POST", token: A.token });
  assert(testPush.status === 200 && testPush.data.configured === true, "测试推送接口异常");
  assert(testPush.data.failed >= 1, "假 endpoint 应发送失败（验证发送逻辑被调用）");
  ok("POST /api/push/test", `sent=${testPush.data.sent} failed=${testPush.data.failed} configured=${testPush.data.configured}`);

  await api("/api/push/unsubscribe", {
    method: "POST",
    token: A.token,
    body: { endpoint: fakeSub.endpoint },
  });
  ok("POST /api/push/unsubscribe");

  console.log("== 导出");
  const exported = await api("/api/export", { token: A.token });
  assert(exported.status === 200, "导出失败");
  for (const field of ["capsules", "dailyAnswers", "activityDraws", "loveTreeWaterings"]) {
    assert(Array.isArray(exported.data[field]), `导出缺少 ${field}`);
  }
  ok("导出包含 capsules / dailyAnswers / activityDraws / loveTreeWaterings");

  await sleep(200);
  await wsA.close();
  console.log(`\n全部通过：${results.length} 项`);
}

main().catch((err) => {
  console.error("\n测试失败:", err.message);
  process.exit(1);
});
