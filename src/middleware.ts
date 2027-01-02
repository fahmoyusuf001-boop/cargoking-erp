import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_EXPIRED_PATH, classifyToken, readToken } from "@/lib/session-token";
import { clientPortalPathAllowed } from "@/lib/client-portal";
import { fuelOnlyPathAllowed, sparesOnlyPathAllowed } from "@/lib/permissions";

const OPEN = [/^\/login$/, /^\/signup$/, /^\/client-signup$/, /^\/forgot-password$/, /^\/reset-password$/, /^\/healthz$/, /^\/api\/auth\//, /^\/api\/client-signup$/, /^\/brand\//, /^\/ayg-auto-spares-logo\.png$/, /^\/ayg-energy-logo\.png$/, /^\/icon/, /^\/icons\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/, /^\/offline\.html$/];

function pass(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-ck-path", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

/** One response: relative redirect plus the cleared cookie. Do not build the redirect and then append headers. */
function authRedirect(req: NextRequest, path: string) {
  const url = req.nextUrl.clone();
  const target = new URL(path, req.nextUrl.origin);
  url.pathname = target.pathname;
  url.search = target.search;
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0, sameSite: "lax" });
  return res;
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const open = OPEN.some((pattern) => pattern.test(path));
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    if (open || path.startsWith("/api/")) return pass(req);
    return authRedirect(req, "/login");
  }
  const kind = await classifyToken(token);
  if (kind === "ok") {
    const claims = await readToken(token);
    if (claims?.scope === "spares" && !sparesOnlyPathAllowed(path) && !open) {
      if (path.startsWith("/api/")) return NextResponse.json({ error: "AYG AUTO SPARES only" }, { status: 403 });
      const url = req.nextUrl.clone();
      url.pathname = "/spares";
      url.search = "";
      return NextResponse.redirect(url, 303);
    }
    if (claims?.scope === "fuel" && !fuelOnlyPathAllowed(path) && !open) {
      if (path.startsWith("/api/")) return NextResponse.json({ error: "Fuel Records only" }, { status: 403 });
      const url = req.nextUrl.clone();
      url.pathname = "/transport/fuel";
      url.search = "";
      return NextResponse.redirect(url, 303);
    }
    if (claims?.portal === "client" && !clientPortalPathAllowed(path) && !open) {
      if (path.startsWith("/api/")) return NextResponse.json({ error: "Client portal only" }, { status: 403 });
      const url = req.nextUrl.clone();
      url.pathname = "/client";
      url.search = "";
      return NextResponse.redirect(url, 303);
    }
    return pass(req);
  }
  if (open || path.startsWith("/api/")) {
    const res = pass(req);
    res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0, sameSite: "lax" });
    return res;
  }
  return authRedirect(req, kind === "expired" ? SESSION_EXPIRED_PATH : "/login");
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
