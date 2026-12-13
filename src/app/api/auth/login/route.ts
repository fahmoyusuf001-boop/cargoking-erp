import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { sessionCookie, signSession } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { PENDING_LOGIN_MESSAGE, REJECTED_LOGIN_MESSAGE, normalizeEmail } from "@/lib/email-policy";
import { findUserByEmail } from "@/lib/users";
import { readFields, relativeRedirect, respond } from "@/lib/http";

export async function POST(req: Request) {
  const fields = await readFields(req);
  const email = normalizeEmail(fields.email || "");
  const password = fields.password || "";
  const user = await findUserByEmail(email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return respond(req, 401, "Email or password is wrong", "/login?error=1");
  }
  if ((user.signupRejectReason || "").trim()) {
    return respond(req, 403, REJECTED_LOGIN_MESSAGE, "/login?error=rejected");
  }
  if (!user.active) {
    return respond(req, 403, PENDING_LOGIN_MESSAGE, "/login?error=pending");
  }
  const token = await signSession(user.id, user.sessionVersion);
  const cookie = sessionCookie(token);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  if ((req.headers.get("accept") || "").includes("application/json") || (req.headers.get("content-type") || "").includes("application/json")) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(cookie.name, cookie.value, cookie.options);
    return res;
  }
  const res = relativeRedirect("/");
  res.cookies.set(cookie.name, cookie.value, cookie.options);
  return res;
}
