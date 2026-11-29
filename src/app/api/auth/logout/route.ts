import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const res = NextResponse.redirect(new URL("/login", req.url), 303);
  res.cookies.set("ck_session", "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
