import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { sessionCookie, signSession } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { PENDING_LOGIN_MESSAGE, REJECTED_LOGIN_MESSAGE, normalizeEmail } from "@/lib/email-policy";
import { CLIENT_PENDING_MESSAGE, CLIENT_SIGNUP_ROLE, CLIENT_SUSPENDED_MESSAGE } from "@/lib/client-portal";
import { findUserByEmail } from "@/lib/users";
import { prisma } from "@/lib/prisma";
import { isFuelOnlyUser, isSparesOnlyUser } from "@/lib/permissions";
import { readFields, relativeRedirect, respond } from "@/lib/http";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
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
  if (user.portalSuspended) {
    return respond(req, 403, CLIENT_SUSPENDED_MESSAGE, "/login?error=suspended");
  }
  if (!user.active) {
    const message = user.requestedRoleKey === CLIENT_SIGNUP_ROLE ? CLIENT_PENDING_MESSAGE : PENDING_LOGIN_MESSAGE;
    return respond(req, 403, message, "/login?error=pending");
  }
  const client = user.requestedRoleKey === CLIENT_SIGNUP_ROLE;
  const roleKeys = (await prisma.userRole.findMany({ where: { userId: user.id }, include: { role: true } })).map((row) => row.role.key);
  const fuelOnly = !client && isFuelOnlyUser({ roleKeys });
  const sparesOnly = !client && !fuelOnly && isSparesOnlyUser({ roleKeys, sparesManager: user.sparesManager, jobCardClerk: user.jobCardClerk });
  const token = await signSession(user.id, user.sessionVersion, client ? "client" : undefined, fuelOnly ? "fuel" : sparesOnly ? "spares" : undefined);
  const cookie = sessionCookie(token);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  if ((req.headers.get("accept") || "").includes("application/json") || (req.headers.get("content-type") || "").includes("application/json")) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(cookie.name, cookie.value, cookie.options);
    return res;
  }
  const res = relativeRedirect(client ? "/client" : fuelOnly ? "/transport/fuel" : sparesOnly ? "/spares" : "/");
  res.cookies.set(cookie.name, cookie.value, cookie.options);
  return res;
}
