/* The service worker caches only the public app shell, never Drive or diary data. */
const version = "__QUIET_DAY_VERSION__";
const prefix = "quiet-day-shell:";
const cacheName = prefix + version;
const here = self.registration.scope;
const diary = new URL("Diary.html", here).href;
const home = new URL("index.html", here).href;
const shell = [diary, home];
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(shell.map(url => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  url.search = "";
  url.hash = "";
  const fallback = url.href === here ? home : url.href;
  if (!shell.includes(fallback)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) return response;
    } catch { /* cached shell below */ }
    const cached = await (await caches.open(cacheName)).match(fallback);
    return cached || Response.error();
  })());
});
