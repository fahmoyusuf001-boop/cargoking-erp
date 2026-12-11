import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { renderServiceWorker } from "../src/lib/pwa-cache";

function buildId(): string {
  const fromEnv = process.env.RENDER_GIT_COMMIT || process.env.GITHUB_SHA || process.env.SOURCE_VERSION || "";
  if (fromEnv.trim()) return fromEnv.trim().slice(0, 12);
  try {
    return execSync("git rev-parse --short=12 HEAD", { encoding: "utf8" }).trim();
  } catch {
    return String(Date.now());
  }
}

const id = buildId();
writeFileSync(new URL("../public/sw.js", import.meta.url), renderServiceWorker(id));
console.log(`service worker cache ck-static-${id}`);
