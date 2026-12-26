import { normalizeEmail } from "@/lib/email-policy";

export const ADMIN_ROLE = "OWNER";
export const OWNER_LOCK_MESSAGE = "The owner account stays Admin and active";
export const LAST_ADMIN_MESSAGE = "The last admin cannot be removed";
export const SUPER_ADMIN_USER_MESSAGE = "Only a Super Admin can change users or roles";

export function ownerEmail(): string {
  return normalizeEmail(process.env.OWNER_EMAIL || "");
}

export function isOwnerEmail(email: string, configured: string | null | undefined = process.env.OWNER_EMAIL): boolean {
  const owner = normalizeEmail(configured || "");
  return Boolean(owner) && normalizeEmail(email) === owner;
}

export function isAdminRole(roleKeys: string[]): boolean {
  return roleKeys.includes(ADMIN_ROLE) || roleKeys.includes("SUPER_ADMIN");
}

export function isSuperAdmin(user: { email?: string | null; roleKeys?: string[] } | null | undefined): boolean {
  if (!user) return false;
  if (user.email && isOwnerEmail(user.email)) return true;
  return Boolean(user.roleKeys?.includes("SUPER_ADMIN"));
}

export function roleChangeRefusal(input: {
  targetEmail: string;
  targetRoleKeys: string[];
  nextRole: string;
  adminCount: number;
  ownerEmail?: string | null;
}): string | null {
  if (isOwnerEmail(input.targetEmail, input.ownerEmail) && input.nextRole !== ADMIN_ROLE) {
    return OWNER_LOCK_MESSAGE;
  }
  if (isAdminRole(input.targetRoleKeys) && input.nextRole !== ADMIN_ROLE && input.adminCount <= 1) {
    return LAST_ADMIN_MESSAGE;
  }
  return null;
}

export function ownerMutationRefusal(email: string, configured: string | null | undefined = process.env.OWNER_EMAIL): string | null {
  return isOwnerEmail(email, configured) ? OWNER_LOCK_MESSAGE : null;
}

export function deactivateRefusal(input: {
  targetEmail: string;
  targetRoleKeys: string[];
  adminCount: number;
  ownerEmail?: string | null;
}): string | null {
  const locked = ownerMutationRefusal(input.targetEmail, input.ownerEmail);
  if (locked) return locked;
  if (isAdminRole(input.targetRoleKeys) && input.adminCount <= 1) return LAST_ADMIN_MESSAGE;
  return null;
}
