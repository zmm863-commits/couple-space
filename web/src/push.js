// SPDX-License-Identifier: AGPL-3.0-only
// Web Push 前端工具：注册 Service Worker、申请权限、订阅/取消、发送测试
import { api } from "./api.js";

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) output[i] = rawData.charCodeAt(i);
  return output;
}

async function ensureRegistration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function getPushStatus() {
  if (!pushSupported() || !window.isSecureContext) {
    return { supported: false, secure: window.isSecureContext, subscribed: false, permission: "unsupported" };
  }
  try {
    const reg = await ensureRegistration();
    const subscription = await reg.pushManager.getSubscription();
    return {
      supported: true,
      secure: true,
      subscribed: Boolean(subscription),
      permission: Notification.permission,
    };
  } catch {
    return { supported: false, secure: true, subscribed: false, permission: Notification.permission || "default" };
  }
}

export async function enablePush() {
  if (!pushSupported()) throw new Error("当前浏览器不支持系统通知");
  if (!window.isSecureContext) {
    throw new Error("需要 HTTPS 访问（https://couple.ppcat.online）才能开启通知");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("通知权限没有被允许，请在浏览器设置里重新允许");
  const keyData = await api("/api/push/public-key");
  if (!keyData.enabled || !keyData.publicKey) throw new Error("服务端尚未启用推送（缺少 VAPID 配置）");
  const reg = await ensureRegistration();
  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
    });
  }
  await api("/api/push/subscribe", {
    method: "POST",
    body: { subscription: subscription.toJSON() },
  });
  return { ok: true, endpoint: subscription.endpoint };
}

export async function disablePush() {
  if (!pushSupported()) return { ok: true };
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const subscription = await reg?.pushManager?.getSubscription?.();
    if (subscription) {
      await api("/api/push/unsubscribe", {
        method: "POST",
        body: { endpoint: subscription.endpoint },
      }).catch(() => {});
      await subscription.unsubscribe();
    }
  } catch {
    /* 忽略 */
  }
  return { ok: true };
}

export async function sendTestPush() {
  return api("/api/push/test", { method: "POST" });
}
