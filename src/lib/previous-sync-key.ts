import { timingSafeEqual } from "crypto";

const MIN_KEY_LENGTH = 16;

function configuredKey(): string {
  return (process.env.PREVIOUS_VALUES_SYNC_KEY || "").trim();
}

function candidateKey(req: Request): string {
  const header = (req.headers.get("x-sync-key") || "").trim();
  if (header) return header;
  const auth = (req.headers.get("authorization") || "").trim();
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function sameKey(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** True only when a configured sync key matches the request. Never logs the key. */
export function isValidPreviousValuesSyncKey(req: Request): boolean {
  const expected = configuredKey();
  if (expected.length < MIN_KEY_LENGTH) return false;
  const given = candidateKey(req);
  if (!given) return false;
  return sameKey(given, expected);
}

/** Cookie sessions must come from this site. A valid sync key skips this check. */
export function browserImportOriginAllowed(req: Request): boolean {
  const host = (req.headers.get("host") || "").trim().toLowerCase();
  const source = req.headers.get("origin") || req.headers.get("referer") || "";
  if (!source) return true;
  try {
    const url = new URL(source);
    return Boolean(host) && url.host.toLowerCase() === host;
  } catch {
    return false;
  }
}
