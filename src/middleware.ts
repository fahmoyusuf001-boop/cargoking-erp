import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_EXPIRED_PATH, classifyToken } from "@/lib/session-token";

const OPEN = [/^\/login$/, /^\/signup$/, /^\/forgot-password$/, /^\/reset-password$/, /^\/healthz$/, /^\/api\/auth\//, /^\/brand\//, /^\/icon/, /^\/icons\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/, /^\/offline\.html$/];

export async function middleware(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.next();
  const kind = await classifyToken(token);
  if (kind === "ok") return NextResponse.next();
  const path = req.nextUrl.pathname;
  const open = OPEN.some((pattern) => pattern.test(path));
  if (kind === "expired" && !open) {
    const res = new NextResponse(null, { status: 303, headers: { Location: SESSION_EXPIRED_PATH } });
    res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
    return res;
  }
  const res = NextResponse.next();
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
