"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { PENDING_LOGIN_MESSAGE, REJECTED_LOGIN_MESSAGE, normalizeEmail } from "@/lib/email-policy";
import { sessionCookie, signSession } from "@/lib/session";
import { findUserByEmail } from "@/lib/users";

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
  if (!user.active) {
    return { error: PENDING_LOGIN_MESSAGE, email };
  }
  const token = await signSession(user.id, user.sessionVersion);
  const cookie = sessionCookie(token);
  const jar = await cookies();
  jar.set(cookie.name, cookie.value, cookie.options);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  redirect("/");
}
