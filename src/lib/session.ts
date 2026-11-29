import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "./prisma";
import { permissionsFor, type Principal } from "./permissions";

const COOKIE = "ck_session";

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) throw new Error("SESSION_SECRET must be at least 16 characters");
  return new TextEncoder().encode(value);
}

export async function signSession(userId: string) {
  return new SignJWT({ uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("12h")
    .setIssuedAt()
    .sign(secret());
}

export function sessionCookie(token: string) {
  return {
    name: COOKIE,
    value: token,
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      maxAge: 60 * 60 * 12,
      secure: process.env.NODE_ENV === "production",
    },
  };
}

export async function getCurrentUser(): Promise<Principal | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const uid = String(payload.uid || "");
    if (!uid) return null;
    const user = await prisma.user.findUnique({
      where: { id: uid },
      include: { roles: { include: { role: true } } },
    });
    if (!user?.active) return null;
    const roleKeys = user.roles.map((row) => row.role.key);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      roleKeys,
      permissions: permissionsFor(roleKeys),
    };
  } catch {
    return null;
  }
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(COOKIE);
}
