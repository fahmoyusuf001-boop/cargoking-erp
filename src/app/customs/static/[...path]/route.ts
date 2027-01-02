import { readFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml" };

export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const rel = (await ctx.params).path.join("/");
  if (rel.includes("..")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const file = path.join(process.cwd(), "vendor/dutycalc/app/dutycalc/static", rel);
  const ext = path.extname(file);
  const raw = readFileSync(file);
  const body = ext === ".html" || ext === ".js" || ext === ".css" ? raw.toString("utf8").replaceAll("/static/", "/customs/static/") : new Uint8Array(raw);
  return new NextResponse(body, { headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "no-cache" } });
}
