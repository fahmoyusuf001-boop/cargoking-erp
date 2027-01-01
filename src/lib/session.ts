import { cache } from "react";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { permissionsFor, type Principal } from "./permissions";
import { SESSION_COOKIE, classifyToken, readToken, sessionCookie, signSession } from "./session-token";

export { SESSION_COOKIE, SESSION_EXPIRED_NOTICE, SESSION_EXPIRED_PATH, sessionCookie, signSession } from "./session-token";

export type SessionRead = { status: "ok"; user: Principal } | { status: "expired" } | { status: "none" };

export const readSession = cache(async (): Promise<SessionRead> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return { status: "none" };
  const kind = await classifyToken(token);
  if (kind === "expired") return { status: "expired" };
  if (kind !== "ok") return { status: "none" };
  const claims = await readToken(token);
  if (!claims) return { status: "none" };
  const user = await prisma.user.findUnique({
    where: { id: claims.uid },
    include: { roles: { include: { role: { include: { grants: true } } } }, userPermissions: true },
  });
  if (!user?.active) return { status: "none" };
  if (claims.sv !== user.sessionVersion) return { status: "none" };
  const roleKeys = user.roles.map((row) => row.role.key);
  const grants = [...new Set([
    ...user.roles.flatMap((row) => row.role.grants.map((grant) => grant.key)),
    ...user.userPermissions.map((grant) => grant.key),
  ])];
  return {
    status: "ok",
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      roleKeys,
      permissions: permissionsFor(roleKeys),
      updatesEditor: user.updatesEditor,
      ownFleetAllocator: user.ownFleetAllocator,
      sparesManager: user.sparesManager,
      jobCardClerk: user.jobCardClerk,
      grants,
    },
  };
});

export async function getCurrentUser(): Promise<Principal | null> {
  const session = await readSession();
  return session.status === "ok" ? session.user : null;
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
