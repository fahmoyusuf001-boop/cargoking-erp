import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { sessionCookie, signSession } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { readFields, respond } from "@/lib/http";

export async function POST(req: Request) {
  const fields = await readFields(req);
  const email = (fields.email || "").toLowerCase().trim();
  const password = fields.password || "";
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return respond(req, 401, "Email or password is wrong", "/login?error=1");
  }
  if (!user.active) {
    return respond(req, 403, "Waiting for an admin to approve your account", "/login?error=pending");
  }
  const token = await signSession(user.id);
  const cookie = sessionCookie(token);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  if ((req.headers.get("accept") || "").includes("application/json") || (req.headers.get("content-type") || "").includes("application/json")) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(cookie.name, cookie.value, cookie.options);
    return res;
  }
  const res = NextResponse.redirect(new URL("/", req.url), 303);
  res.cookies.set(cookie.name, cookie.value, cookie.options);
  return res;
}
