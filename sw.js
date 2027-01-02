// Offline support: always try the network first (so updates show right away),
// fall back to the last cached copy when offline.
const CACHE = "money-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const key = url.pathname.endsWith("data.enc.json") ? "data.enc.json" : e.request;
  e.respondWith(
    fetch(e.request, { cache: "no-store" })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
        return res;
      })
      .catch(() => caches.match(key).then((hit) => hit || caches.match("index.html")))
  );
});

// Alerts. The push service only ever carries this text encrypted to this phone,
// so nobody along the way can read it.
self.addEventListener("push", (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { body: e.data && e.data.text() }; }
  const title = msg.title || "Money";
  e.waitUntil(self.registration.showNotification(title, {
    body: msg.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: msg.tag || "money-alerts",   // a new alert replaces the old banner instead of stacking
    renotify: true,
    data: { url: msg.url || "?tab=alerts" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data || {}).url || "?tab=alerts", self.location.href).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url.startsWith(self.location.origin) && "focus" in w) return w.focus();
    return self.clients.openWindow(url);
  }));
});
