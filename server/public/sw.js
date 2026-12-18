// SPDX-License-Identifier: AGPL-3.0-only
/* 双人小窝 Service Worker：接收 Web Push 并展示通知 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "双人小窝", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "双人小窝";
  const options = {
    body: data.body || "",
    icon: "/icon.svg",
    tag: data.tag || "couple-space",
    data: { url: data.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of all) {
        if ("focus" in client) {
          try {
            await client.focus();
            if ("navigate" in client) client.navigate(url).catch(() => {});
            return;
          } catch {
            /* 继续尝试其他窗口 */
          }
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })(),
  );
});
