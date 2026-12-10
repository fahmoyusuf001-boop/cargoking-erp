import { NextResponse } from "next/server";

export async function readFields(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const body = (await req.json()) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, value == null ? "" : String(value)]));
  }
  const form = await req.formData();
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

export function wantsJson(req: Request): boolean {
  const accept = req.headers.get("accept") || "";
  const type = req.headers.get("content-type") || "";
  return accept.includes("application/json") || type.includes("application/json");
}

/** A path the browser can follow. Never an absolute URL built from the request host. */
export function relativeLocation(path: string, message?: { key: "error" | "ok"; value: string }): string {
  const parsed = new URL(path, "http://redirect.invalid");
  if (parsed.origin !== "http://redirect.invalid" || !parsed.pathname.startsWith("/")) {
    throw new Error("Redirect must be a relative path");
  }
  if (message) parsed.searchParams.set(message.key, message.value.slice(0, 240));
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function relativeRedirect(path: string, status = 303) {
  return new NextResponse(null, { status, headers: { Location: relativeLocation(path) } });
}

export function respond(req: Request, status: number, message: string, redirectTo: string, extra?: Record<string, unknown>) {
  if (wantsJson(req)) {
    if (status >= 400) return NextResponse.json({ error: message, ...extra }, { status });
    return NextResponse.json({ ok: true, message, ...extra });
  }
  const location = relativeLocation(redirectTo, { key: status >= 400 ? "error" : "ok", value: message });
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}
