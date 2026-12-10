/* Generated at build time. Cache name changes every deploy. */
const CACHE = "ck-static-b233444d6697";
const OFFLINE = "/offline.html";
const shouldCache = function shouldCache(input){if(input.method!=="GET")return"bypass";if(input.mode==="navigate"||input.accept.includes("text/html"))return"navigate";if(input.pathname.startsWith("/api/")||input.pathname.startsWith("/_next/data/"))return"bypass";if(input.pathname==="/offline.html"||input.pathname.startsWith("/icons/")||input.pathname.startsWith("/_next/static/")||input.pathname==="/brand/logo.png"||input.pathname==="/brand/mark.png"){return"static"}return"bypass"};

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
