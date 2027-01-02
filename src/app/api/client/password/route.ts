import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser, sessionCookie, signSession } from "@/lib/session";
import { isClientUser } from "@/lib/client-portal";
import { readFields, respond } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";
import { changeOwnPassword } from "@/server/client-portal";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in", "/login");
  if (!isClientUser(user)) return respond(req, 403, "Client portal only", "/");
  const fields = await readFields(req);
  try {
    await changeOwnPassword(user, fields.current || "", fields.next || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/client/password");
    throw error;
  }
  const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true } });
  const token = await signSession(user.id, fresh?.sessionVersion ?? 0, "client");
  const cookie = sessionCookie(token);
  if ((req.headers.get("accept") || "").includes("application/json")) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(cookie.name, cookie.value, cookie.options);
    return res;
  }
  const jar = await cookies();
  jar.set(cookie.name, cookie.value, cookie.options);
  return respond(req, 200, "Password updated.", "/client/password");
}
