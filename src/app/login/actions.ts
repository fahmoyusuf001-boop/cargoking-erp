"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { sessionCookie, signSession } from "@/lib/session";

export type LoginState = { error: string; email: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return { error: "Email or password is wrong", email };
  }
  if (!user.active) {
    return { error: "Waiting for an admin to approve your account", email };
  }
  const token = await signSession(user.id);
  const cookie = sessionCookie(token);
  const jar = await cookies();
  jar.set(cookie.name, cookie.value, cookie.options);
  await writeAudit({ userId: user.id, action: "LOGIN", entity: "User", entityId: user.id, summary: "Signed in" });
  redirect("/");
}
