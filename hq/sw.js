// Bottega HQ service worker: caches the app shell only. Supabase data is never cached.
const CACHE = "hq-shell-v15";
const SHELL = ["/hq/", "/hq/index.html", "/hq/hq.css", "/hq/hq.js", "/radar/config.js",
  "/radar/vendor/supabase-2.120.1.js", "/radar/icons/icon-192.png", "/hq/manifest.webmanifest"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("hq-") && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !SHELL.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match("/hq/index.html"))));
});
