import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cacheName, renderServiceWorker, shouldCache } from "../src/lib/pwa-cache";

describe("installable app cache", () => {
  it("caches only static files and never pages, APIs or downloads", () => {
    expect(shouldCache({ pathname: "/_next/static/chunks/app.js", method: "GET", mode: "same-origin", accept: "*/*" })).toBe("static");
    expect(shouldCache({ pathname: "/icons/icon-192.png", method: "GET", mode: "same-origin", accept: "image/png" })).toBe("static");
    expect(shouldCache({ pathname: "/", method: "GET", mode: "navigate", accept: "text/html" })).toBe("navigate");
    expect(shouldCache({ pathname: "/updates/abc", method: "GET", mode: "navigate", accept: "text/html" })).toBe("navigate");
    expect(shouldCache({ pathname: "/api/attachments/1", method: "GET", mode: "same-origin", accept: "application/pdf" })).toBe("bypass");
    expect(shouldCache({ pathname: "/api/admin/backup", method: "GET", mode: "same-origin", accept: "*/*" })).toBe("bypass");
    expect(shouldCache({ pathname: "/api/export/accounting", method: "GET", mode: "same-origin", accept: "*/*" })).toBe("bypass");
    expect(shouldCache({ pathname: "/brand/letterhead.pdf", method: "GET", mode: "same-origin", accept: "application/pdf" })).toBe("bypass");
  });

  it("changes the cache name on every deploy and keeps the offline page", () => {
    expect(cacheName("aaa")).not.toBe(cacheName("bbb"));
    const source = renderServiceWorker("deploy123");
    expect(source).toContain("ck-static-deploy123");
    expect(source).toContain('fetch(event.request).catch(() => caches.match(OFFLINE))');
    expect(readFileSync("public/offline.html", "utf8")).toContain("No internet - please reconnect");
  });
});
