"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { PENDING_LOGIN_MESSAGE, REJECTED_LOGIN_MESSAGE, normalizeEmail } from "@/lib/email-policy";
import { CLIENT_PENDING_MESSAGE, CLIENT_SIGNUP_ROLE, CLIENT_SUSPENDED_MESSAGE } from "@/lib/client-portal";
import { sessionCookie, signSession } from "@/lib/session";
import { findUserByEmail } from "@/lib/users";
import { prisma } from "@/lib/prisma";
import { isFuelOnlyUser, isSparesOnlyUser } from "@/lib/permissions";

export type LoginState = { error: string; email: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get("email") || ""));
  const password = String(formData.get("password") || "");
  const user = await findUserByEmail(email);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return { error: "Email or password is wrong", email };
  }
  if ((user.signupRejectReason || "").trim()) {
    return { error: REJECTED_LOGIN_MESSAGE, email };
  }
  if (user.portalSuspended) {
    return { error: CLIENT_SUSPENDED_MESSAGE, email };
  }
  if (!user.active) {
    return { error: user.requestedRoleKey === CLIENT_SIGNUP_ROLE ? CLIENT_PENDING_MESSAGE : PENDING_LOGIN_MESSAGE, email };
  }
  const client = user.requestedRoleKey === CLIENT_SIGNUP_ROLE;
  const roleKeys = (await prisma.userRole.findMany({ where: { userId: user.id }, include: { role: true } })).map((row) => row.role.key);
  const fuelOnly = !client && isFuelOnlyUser({ roleKeys });
  const sparesOnly = !client && !fuelOnly && isSparesOnlyUser({ roleKeys, sparesManager: user.sparesManager, jobCardClerk: user.jobCardClerk });
  const token = await signSession(user.id, user.sessionVersion, client ? "client" : undefined, fuelOnly ? "fuel" : sparesOnly ? "spares" : undefined);
  const cookie = sessionCookie(token);
  const jar = await cookies();
  jar.set(cookie.name, cookie.value, cookie.options);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  redirect(client ? "/client" : fuelOnly ? "/transport/fuel" : sparesOnly ? "/spares" : "/");
}
