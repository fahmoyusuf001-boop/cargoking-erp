/** What the service worker may touch. HTML, APIs, downloads and anything else stay on the network. */
export function shouldCache(input: { pathname: string; method: string; mode: string; accept: string }): "static" | "navigate" | "bypass" {
  if (input.method !== "GET") return "bypass";
  if (input.mode === "navigate" || input.accept.includes("text/html")) return "navigate";
  if (input.pathname.startsWith("/api/") || input.pathname.startsWith("/_next/data/")) return "bypass";
  if (
    input.pathname === "/offline.html" ||
    input.pathname.startsWith("/icons/") ||
    input.pathname.startsWith("/_next/static/") ||
    input.pathname === "/brand/logo.png" ||
    input.pathname === "/brand/mark.png"
  ) {
    return "static";
  }
  return "bypass";
}

export function cacheName(buildId: string): string {
  return `ck-static-${buildId}`;
}

export function renderServiceWorker(buildId: string): string {
  return `/* Generated at build time. Cache name changes every deploy. */
const CACHE = ${JSON.stringify(cacheName(buildId))};
const OFFLINE = "/offline.html";
const shouldCache = ${shouldCache.toString()};

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([
      OFFLINE,
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/apple-touch-icon.png",
      "/brand/logo.png",
      "/brand/mark.png",
    ])).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("ck-static-") && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const decision = shouldCache({
    pathname: url.pathname,
    method: event.request.method,
    mode: event.request.mode,
    accept: event.request.headers.get("accept") || "",
  });
  if (decision === "bypass") return;
  if (decision === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
    return;
  }
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(event.request);
      const fetched = fetch(event.request).then((response) => {
        if (response.ok && response.type === "basic") cache.put(event.request, response.clone());
        return response;
      }).catch(() => cached);
      return cached || fetched;
    }),
  );
});
`;
}
