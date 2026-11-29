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

export function respond(req: Request, status: number, message: string, redirectTo: string, extra?: Record<string, unknown>) {
  if (wantsJson(req)) {
    if (status >= 400) return NextResponse.json({ error: message, ...extra }, { status });
    return NextResponse.json({ ok: true, message, ...extra });
  }
  const url = new URL(redirectTo, req.url);
  url.searchParams.set(status >= 400 ? "error" : "ok", message.slice(0, 240));
  return NextResponse.redirect(url, 303);
}
