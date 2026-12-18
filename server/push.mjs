// SPDX-License-Identifier: AGPL-3.0-only
// Web Push：VAPID 配置、订阅、向用户/对方发送、纪念日/时间胶囊/每日一问提醒
import { setVapidDetails, sendNotification } from "web-push";
import { query, getSetting, setSetting } from "./db.mjs";

const publicKey = process.env.VAPID_PUBLIC_KEY || "";
const privateKey = process.env.VAPID_PRIVATE_KEY || "";
const subject = process.env.VAPID_SUBJECT || "mailto:25894126@qq.com";

let configured = false;
if (publicKey && privateKey) {
  try {
    setVapidDetails(subject, publicKey, privateKey);
    configured = true;
  } catch (err) {
    console.warn("[push] VAPID 配置失败:", err.message);
  }
}

export function isPushConfigured() {
  return configured;
}

export function getVapidPublicKey() {
  return publicKey;
}

function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function saveSubscription(userId, subscription) {
  const endpoint = subscription?.endpoint;
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new Error("订阅信息不完整");
  await query(
    `insert into push_subscriptions(user_id, endpoint, p256dh, auth) values($1, $2, $3, $4)
     on conflict(endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [userId, String(endpoint).slice(0, 1200), String(p256dh).slice(0, 300), String(auth).slice(0, 300)],
  );
}

export async function removeSubscription(endpoint) {
  await query("delete from push_subscriptions where endpoint = $1", [String(endpoint || "").slice(0, 1200)]);
}

export async function listUserSubscriptions(userId) {
  const r = await query(
    "select id, endpoint, p256dh, auth from push_subscriptions where user_id = $1 order by id desc",
    [userId],
  );
  return r.rows;
}

export async function sendPushToUser(userId, payload) {
  if (!configured) return { sent: 0, failed: 0, configured: false };
  const rows = await listUserSubscriptions(userId);
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload),
        { TTL: 86400 },
      );
      sent += 1;
    } catch (err) {
      failed += 1;
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await query("delete from push_subscriptions where id = $1", [row.id]).catch(() => {});
      }
    }
  }
  return { sent, failed, configured: true };
}

export async function getPartnerId(userId) {
  const r = await query("select id from users where id <> $1 order by created_at asc limit 1", [userId]);
  return r.rows[0]?.id || null;
}

export async function notifyPartner(userId, payload) {
  const partnerId = await getPartnerId(userId);
  if (!partnerId) return { sent: 0, failed: 0 };
  return sendPushToUser(partnerId, payload);
}

export async function notifyBoth(payload) {
  const users = (await query("select id from users")).rows;
  let sent = 0;
  let failed = 0;
  for (const user of users) {
    const r = await sendPushToUser(user.id, payload);
    sent += r.sent || 0;
    failed += r.failed || 0;
  }
  return { sent, failed };
}

export async function checkReminders(now = new Date()) {
  if (!configured) return;
  const today = localDateStr(now);
  const hour = now.getHours();

  // 1) 纪念日 / 生日 / 在一起周年（当天 9 点后提醒一次）
  const dates = (await query("select * from couple_dates")).rows;
  for (const item of dates) {
    const parts = String(item.date_text || "").split("-");
    if (parts.length !== 3) continue;
    if (`${parts[1]}-${parts[2]}` !== today.slice(5)) continue;
    const yearDiff = Number(today.slice(0, 4)) - Number(parts[0]);
    if (item.kind === "together" && yearDiff < 1) continue;
    if (hour < 9) continue;
    const marker = `push_day_${today}_${item.id}`;
    if (await getSetting(marker)) continue;
    const text =
      item.kind === "together" ? `在一起 ${yearDiff} 周年纪念日` : `今天是「${item.title}」`;
    await notifyBoth({
      title: "双人小窝 · 纪念日",
      body: text,
      url: "/",
      tag: marker,
    });
    await setSetting(marker, "1");
  }

  // 2) 时间胶囊解锁
  const capsules = (await query("select id, title from time_capsules where unlock_at <= now()")).rows;
  for (const capsule of capsules) {
    const marker = `push_capsule_${capsule.id}`;
    if (await getSetting(marker)) continue;
    await notifyBoth({
      title: "双人小窝 · 时间胶囊",
      body: `时间胶囊「${capsule.title}」已解锁，去看看写了什么吧`,
      url: "/",
      tag: marker,
    });
    await setSetting(marker, "1");
  }

  // 3) 每日一问：当天还没有人回答时，9 点后提醒一次
  if (hour >= 9) {
    const marker = `push_daily_${today}`;
    if (!(await getSetting(marker))) {
      const count = await query("select count(*)::int as c from daily_answers where question_date = $1", [today]);
      if (count.rows[0].c === 0) {
        await notifyBoth({
          title: "双人小窝 · 每日一问",
          body: "今天的问题已更新，来聊聊你们的第一反应吧",
          url: "/",
          tag: marker,
        });
        await setSetting(marker, "1");
      }
    }
  }
}

let timer = null;

export function initPushScheduler() {
  if (!configured) {
    console.log("[push] 未配置 VAPID 密钥，Web Push 已禁用");
    return;
  }
  const run = () =>
    checkReminders().catch((err) => {
      console.warn("[push] reminder failed:", err.message);
    });
  setTimeout(run, 20000).unref?.();
  timer = setInterval(run, 10 * 60 * 1000);
  timer.unref?.();
  console.log("[push] Web Push 已启用");
}
