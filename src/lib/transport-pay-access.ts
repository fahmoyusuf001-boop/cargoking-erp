import { TRANSPORT_PAY } from "@/lib/permissions";

const ROLE_KEYS = new Set(["ACCOUNTANT", "ACCOUNTS", "OWNER", "ADMIN", "ADMINISTRATOR", "SUPER_ADMIN"]);
const ROLE_NAMES = new Set(["accounts", "accountant", "accounts team", "admin", "administrator", "super admin"]);

/** Accounts and Admin profiles, including Accountant / Administrator / Super Admin. Not other roles. */
export function roleReceivesTransportPay(role: { key?: string | null; name?: string | null }): boolean {
  const key = (role.key || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (ROLE_KEYS.has(key)) return true;
  const name = (role.name || "").trim().toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (ROLE_NAMES.has(name)) return true;
  const first = name.split(" ")[0];
  return first === "accounts" || first === "accountant" || first === "admin" || first === "administrator";
}

export function firstName(name: string): string {
  return name.trim().toLowerCase().split(/\s+/)[0] || "";
}

export type NameMatch<T> = { status: "one"; person: T } | { status: "none" } | { status: "many"; count: number };

/** First-name match. Several people with the same first name are left alone. */
export function matchFirstName<T extends { name: string }>(people: T[], wanted: string): NameMatch<T> {
  const key = wanted.trim().toLowerCase();
  const found = people.filter((person) => firstName(person.name) === key);
  if (found.length === 1) return { status: "one", person: found[0] };
  if (found.length === 0) return { status: "none" };
  return { status: "many", count: found.length };
}

export const TRANSPORT_PAY_NAMES = ["Zayyana", "Najma"] as const;
export { TRANSPORT_PAY };
