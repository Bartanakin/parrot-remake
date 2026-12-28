// Keeps the app shell available offline. Google and Claude requests always go to the network.
const CACHE = "parrot-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== "parrot-photos").map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// The server's own pages (Claude's sign-in), the Firefox extension and the legal pages are never kept or answered from here.
const SERVER = /^\/(mcp|authorize|oauth|google|firefox|privacy|terms|\.well-known)(\/|$)/;

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (SERVER.test(url.pathname)) return;
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Network first so updates arrive; fall back to the cached copy when offline.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r ?? caches.match("./"))),
  );
});
