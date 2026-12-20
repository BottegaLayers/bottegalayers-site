// Trend Radar service worker: caches the app shell so the PWA opens instantly.
// Data requests (Supabase) always go to the network and are never cached.
const CACHE = "radar-shell-v3";
const SHELL = ["/radar/", "/radar/index.html", "/radar/radar.css", "/radar/radar.js", "/radar/config.js",
  "/radar/vendor/supabase-2.120.1.js", "/radar/icons/icon-192.png", "/radar/manifest.webmanifest"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith("/radar/")) return;
  // network first, fall back to cache (keeps the shell fresh after deploys)
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match("/radar/index.html"))));
});
