import { normalizeEmail } from "@/lib/email-policy";
import { prisma } from "@/lib/prisma";

export async function findUserByEmail(email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return prisma.user.findFirst({
    where: { email: { equals: normalized, mode: "insensitive" }, deletedAt: null },
  });
}

export async function countPendingAccounts(): Promise<number> {
  return prisma.user.count({ where: { active: false, signupRejectReason: null, deletedAt: null, NOT: { requestedRoleKey: "CLIENT" } } });
}

export async function countPendingClientRequests(): Promise<number> {
  return prisma.user.count({ where: { active: false, portalSuspended: false, signupRejectReason: null, deletedAt: null, requestedRoleKey: "CLIENT" } });
}
