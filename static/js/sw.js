/* Todo-List service worker: installable PWA + graceful offline reads. */
const CACHE = "todo-shell-v20";
const OFFLINE_URL = "/static/offline.html";
const OFFLINE_APP_URL = "/static/offline-app.js";
// Django's ManifestStaticFilesStorage appends a 12-char content hash to
// collected assets, so a hashed URL is immutable across builds.
const HASHED_ASSET = /\.[0-9a-f]{12}\.[^/]+$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, OFFLINE_APP_URL]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache downloads or auth pages.
  if (url.pathname.startsWith("/api/export")) return;
  if (url.pathname.startsWith("/accounts/")) return;
  if (url.pathname === "/sw.js") return;

  // Page loads: always try the network; show a friendly page when offline.
  if (request.mode === "navigate") {
    if (self.navigator.onLine === false) {
      event.respondWith(caches.match(OFFLINE_URL));
      return;
    }
    event.respondWith(
      fetch(new Request(request, { cache: "no-store" })).catch(() =>
        caches.match(OFFLINE_URL)
      )
    );
    return;
  }

  // Static assets: hashed files are immutable, so serve them cache-first
  // (instant repeat loads and offline support without waiting on the network).
  // Unhashed files keep network-first so updates still appear.
  if (url.pathname.startsWith("/static/")) {
    if (HASHED_ASSET.test(url.pathname)) {
      event.respondWith(
        caches.match(request, { ignoreSearch: true }).then(
          (cached) =>
            cached ||
            fetch(request).then((response) => {
              if (response.ok) {
                const copy = response.clone();
                caches.open(CACHE).then((cache) => cache.put(request, copy));
              }
              return response;
            })
        )
      );
      return;
    }
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // API responses can contain authenticated user data; never persist them.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request));
  }
});
