import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "ck_session";
/** Absolute session lifetime. Activity does not extend it. */
export const SESSION_SECONDS = 60 * 60 * 2;
/** The cookie outlives the token briefly so the browser still sends an expired token and login can say so. */
export const SESSION_COOKIE_SECONDS = SESSION_SECONDS + 120;
export const SESSION_EXPIRED_PATH = "/login?expired=1";
export const SESSION_EXPIRED_NOTICE = "Your session expired, please sign in again";

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) throw new Error("SESSION_SECRET must be at least 16 characters");
  return new TextEncoder().encode(value);
}

export async function signSession(userId: string, sessionVersion?: number, portal?: "client", scope?: "fuel" | "spares") {
  const version = sessionVersion ?? 0;
  const issued = Math.floor(Date.now() / 1000);
  return new SignJWT({ uid: userId, sv: version, ...(portal ? { portal } : {}), ...(scope ? { scope } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(issued)
    .setExpirationTime(issued + SESSION_SECONDS)
    .sign(secret());
}

export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      maxAge: SESSION_COOKIE_SECONDS,
      secure: process.env.NODE_ENV === "production",
    },
  };
}

export async function classifyToken(token: string): Promise<"ok" | "expired" | "invalid"> {
  try {
    await jwtVerify(token, secret());
    return "ok";
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
    return code === "ERR_JWT_EXPIRED" ? "expired" : "invalid";
  }
}

export async function signShareToken(userId: string, src: string, name: string) {
  const issued = Math.floor(Date.now() / 1000);
  return new SignJWT({ uid: userId, src, name, kind: "share" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(issued)
    .setExpirationTime(issued + 15 * 60)
    .sign(secret());
}

export async function readShareToken(token: string): Promise<{ uid: string; src: string; name: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    if (payload.kind !== "share") return null;
    const uid = String(payload.uid || "");
    const src = String(payload.src || "");
    const name = String(payload.name || "document.pdf");
    if (!uid || !src.startsWith("/api/")) return null;
    return { uid, src, name };
  } catch {
    return null;
  }
}

export async function readToken(token: string): Promise<{ uid: string; sv: number; portal?: string; scope?: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    const uid = String(payload.uid || "");
    if (!uid) return null;
    return { uid, sv: typeof payload.sv === "number" ? payload.sv : 0, portal: typeof payload.portal === "string" ? payload.portal : undefined, scope: typeof payload.scope === "string" ? payload.scope : undefined };
  } catch {
    return null;
  }
}
