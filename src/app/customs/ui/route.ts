import { readFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

function page(name: string) {
  return readFileSync(path.join(process.cwd(), "vendor/dutycalc/app/dutycalc/static", name), "utf8")
    .replaceAll("__V__", "erp")
    .replaceAll("__VERSION__", "1.3.7")
    .replaceAll("/static/", "/customs/static/");
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) return NextResponse.redirect(new URL("/login", req.url));
  return new NextResponse(page("index.html"), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
