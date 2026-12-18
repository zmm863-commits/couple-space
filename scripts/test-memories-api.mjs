// SPDX-License-Identifier: AGPL-3.0-only
// 回忆模块 API + WebSocket 广播测试（相册/纪念日/愿望/日记/导出）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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
    next(predicate = () => true, timeoutMs = 5000) {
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

async function login(name) {
  const res = await api("/api/auth/login", { method: "POST", body: { name, password: "test1234" } });
  assert(res.status === 200, `登录 ${name} 失败`);
  return res.data;
}

async function main() {
  console.log("== 准备");
  const A = await login("小明");
  const B = await login("小红");
  const wsA = connectWs(A.token);
  await wsA.open();
  await wsA.next((m) => m.type === "welcome");
  ok("WS 已连接");

  console.log("== 相册");
  const form = new FormData();
  const image = fs.readFileSync("/tmp/couple-photo2.jpg");
  form.append("file", new Blob([image], { type: "image/jpeg" }), "api-test.jpg");
  const uploaded = await api("/api/upload", { method: "POST", token: A.token, form });
  assert(uploaded.status === 200 && uploaded.data.url?.startsWith("/uploads/"), "上传失败");
  const created = await api("/api/photos", {
    method: "POST",
    token: A.token,
    body: { url: uploaded.data.url, caption: "API 测试照片" },
  });
  assert(created.status === 200 && created.data.photo?.id, "创建相册照片失败");
  const photoId = created.data.photo.id;
  const broadcastNew = await wsA.next((m) => m.type === "photo:new" && String(m.photo?.id) === String(photoId));
  assert(broadcastNew.photo.caption === "API 测试照片", "photo:new 广播内容不对");
  ok("POST /api/photos + photo:new 广播");

  const list = await api("/api/photos", { token: A.token });
  assert(list.data.items.some((p) => p.id === photoId), "相册列表缺少新照片");
  ok("GET /api/photos", `共 ${list.data.items.length} 张`);

  const badPhoto = await api("/api/photos", { method: "POST", token: A.token, body: { url: "http://evil/x.jpg" } });
  assert(badPhoto.status === 400, "非 /uploads 地址应被拒绝");
  ok("照片地址校验（非上传路径 400）");

  const forbiddenDelete = await api(`/api/photos/${photoId}`, { method: "DELETE", token: B.token });
  assert(forbiddenDelete.status === 403, "非作者删除应 403");
  ok("非作者不能删除照片（403）");

  const deleted = await api(`/api/photos/${photoId}`, { method: "DELETE", token: A.token });
  assert(deleted.status === 200, "作者删除失败");
  const broadcastRemoved = await wsA.next((m) => m.type === "photo:removed" && String(m.id) === String(photoId));
  assert(String(broadcastRemoved.id) === String(photoId), "photo:removed 广播不对");
  ok("DELETE /api/photos + photo:removed 广播");

  console.log("== 纪念日");
  const together = await api("/api/couple/dates", {
    method: "POST",
    token: A.token,
    body: { kind: "together", date: "2024-05-20" },
  });
  assert(together.status === 200 && together.data.item?.kind === "together", "保存在一起的第一天失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "dates");
  const together2 = await api("/api/couple/dates", {
    method: "POST",
    token: B.token,
    body: { kind: "together", date: "2024-05-21" },
  });
  assert(together2.status === 200, "更新在一起的第一天失败");
  let dates = await api("/api/couple/dates", { token: A.token });
  const togetherRows = dates.data.items.filter((d) => d.kind === "together");
  assert(togetherRows.length === 1 && togetherRows[0].date === "2024-05-21", "together 应只有一条且被更新");
  ok("在一起的第一天 upsert（只保留一条）");
  await api("/api/couple/dates", {
    method: "POST",
    token: A.token,
    body: { kind: "together", date: "2024-05-20" },
  });
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "dates");

  const badDate = await api("/api/couple/dates", {
    method: "POST",
    token: A.token,
    body: { kind: "custom", title: "无效日期", date: "2024-13-40" },
  });
  assert(badDate.status === 400, "无效日期应 400");
  ok("无效日期校验（400）");

  const custom = await api("/api/couple/dates", {
    method: "POST",
    token: A.token,
    body: { kind: "custom", title: "API 测试纪念日", date: "2024-07-07" },
  });
  assert(custom.status === 200 && custom.data.item?.title === "API 测试纪念日", "创建纪念日失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "dates");
  const customDel = await api(`/api/couple/dates/${custom.data.item.id}`, { method: "DELETE", token: A.token });
  assert(customDel.status === 200, "删除纪念日失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "dates");
  dates = await api("/api/couple/dates", { token: A.token });
  assert(!dates.data.items.some((d) => d.id === custom.data.item.id), "纪念日未删除");
  ok("纪念日增删查 + couple:changed 广播");

  console.log("== 一起做的事");
  const wish = await api("/api/wishes", { method: "POST", token: A.token, body: { title: "API 测试愿望" } });
  assert(wish.status === 200 && wish.data.item?.id, "创建愿望失败");
  const wishId = wish.data.item.id;
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "wishes");
  const emptyWish = await api("/api/wishes", { method: "POST", token: A.token, body: { title: "   " } });
  assert(emptyWish.status === 400, "空愿望应 400");
  ok("空愿望校验（400）");

  const done = await api(`/api/wishes/${wishId}`, { method: "PATCH", token: B.token, body: { done: true } });
  assert(done.status === 200 && done.data.item.done === true, "勾选愿望失败");
  assert(done.data.item.doneBy === B.user.id && done.data.item.doneByName === "小红", "完成人记录不对");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "wishes");
  ok("愿望打勾并记录完成人", `doneBy=${done.data.item.doneByName}`);

  const undone = await api(`/api/wishes/${wishId}`, { method: "PATCH", token: A.token, body: { done: false } });
  assert(undone.status === 200 && undone.data.item.done === false && undone.data.item.doneBy === null, "取消完成失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "wishes");
  ok("愿望取消完成（清空完成人）");

  const wishDel = await api(`/api/wishes/${wishId}`, { method: "DELETE", token: A.token });
  assert(wishDel.status === 200, "删除愿望失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "wishes");
  ok("愿望增删改查");

  console.log("== 情侣日记");
  const diary = await api("/api/diaries", {
    method: "POST",
    token: A.token,
    body: { mood: "🥰", text: "API 测试日记" },
  });
  assert(diary.status === 200 && diary.data.item?.text === "API 测试日记", "写日记失败");
  const diaryId = diary.data.item.id;
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "diaries");
  const emptyDiary = await api("/api/diaries", { method: "POST", token: A.token, body: { text: "  " } });
  assert(emptyDiary.status === 400, "空日记应 400");
  ok("空日记校验（400）");

  const diaryForbidden = await api(`/api/diaries/${diaryId}`, { method: "DELETE", token: B.token });
  assert(diaryForbidden.status === 403, "非作者删除日记应 403");
  ok("非作者不能删除日记（403）");

  const diaryDel = await api(`/api/diaries/${diaryId}`, { method: "DELETE", token: A.token });
  assert(diaryDel.status === 200, "删除日记失败");
  await wsA.next((m) => m.type === "couple:changed" && m.scope === "diaries");
  ok("日记发布/删除 + 广播");

  console.log("== 导出");
  const exported = await api("/api/export", { token: A.token });
  assert(exported.status === 200, "导出失败");
  for (const key of ["photos", "coupleDates", "wishes", "diaries"]) {
    assert(Array.isArray(exported.data[key]), `导出缺少 ${key}`);
  }
  ok("导出包含 photos / coupleDates / wishes / diaries", `photos=${exported.data.photos.length} diaries=${exported.data.diaries.length}`);

  await sleep(200);
  await wsA.close();
  console.log(`\n全部通过：${results.length} 项`);
}

main().catch((err) => {
  console.error("\n测试失败:", err.message);
  process.exit(1);
});
