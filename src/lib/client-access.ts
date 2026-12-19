import { isSuperAdmin } from "@/lib/account-guards";
import { clientLabel } from "@/lib/office";

export const CLIENT_MODULES = ["UPDATES", "DELIVERY"] as const;
export type ClientModule = (typeof CLIENT_MODULES)[number];
export const ALL_CLIENTS = "ALL";

export type Assignment = { userId: string; module: ClientModule; clientKey: string };

export function clientAccessKey(officeClient: string | null | undefined, other?: string | null): string {
  return clientLabel(officeClient, other).trim().toUpperCase();
}

export function normalizeClientKey(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

export function unrestrictedClientAccess(user: { roleKeys?: string[]; email?: string | null } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  const keys = user.roleKeys || [];
  return keys.includes("OWNER") || keys.includes("SUPER_ADMIN") || keys.includes("ACCOUNTANT");
}

export function userClientModules(roleKeys: string[]): ClientModule[] {
  return CLIENT_MODULES.filter((module) => roleKeys.includes(module));
}

function isModule(value: string): value is ClientModule {
  return value === "UPDATES" || value === "DELIVERY";
}

export function asAssignments(rows: { userId: string; module: string; clientKey: string }[]): Assignment[] {
  return rows.filter((row): row is Assignment => isModule(row.module)).map((row) => ({
    userId: row.userId,
    module: row.module,
    clientKey: normalizeClientKey(row.clientKey),
  }));
}

export type DeliveryClientLimit = "all" | "legacy" | string[];

/**
 * The Delivery Order role sees every client. Client checkboxes do not hide the desk.
 * Updates keeps its own client filter.
 */
export function deliveryClientLimit(
  user: { id?: string; roleKeys?: string[]; permissions?: { DELIVERY?: { view?: boolean } } } | null | undefined,
  scope: "any" | ClientModule,
  _assignments: Assignment[],
): DeliveryClientLimit {
  const keys = user?.roleKeys || [];
  const worksDo = keys.includes("DELIVERY") || Boolean(user?.permissions?.DELIVERY?.view);
  if (!worksDo || scope === "UPDATES") return "legacy";
  return "all";
}

export function deliveryLimitAllows(limit: string[], officeClient: string | null | undefined, other?: string | null): boolean {
  return limit.includes(clientAccessKey(officeClient, other));
}

/** True when this module lets the user see the client. No specific handler means the whole module can see it. */
export function moduleSeesClient(module: ClientModule, clientKey: string, userId: string, assignments: Assignment[]): boolean {
  const key = normalizeClientKey(clientKey);
  const mine = assignments.filter((row) => row.userId === userId && row.module === module);
  if (mine.some((row) => row.clientKey === ALL_CLIENTS)) return true;
  const handlers = assignments.filter((row) => row.module === module && row.clientKey === key);
  if (!handlers.length) return true;
  return handlers.some((row) => row.userId === userId);
}

export function canSeeClient(input: {
  unrestricted: boolean;
  modules: ClientModule[];
  userId: string;
  clientKey: string;
  assignments: Assignment[];
}): boolean {
  if (input.unrestricted) return true;
  if (!input.modules.length) return true;
  return input.modules.some((module) => moduleSeesClient(module, input.clientKey, input.userId, input.assignments));
}

/** Client keys to hide. Empty means the where-clause adds nothing. */
export function deniedClientKeys(userId: string, modules: ClientModule[], assignments: Assignment[]): string[] {
  if (!modules.length) return [];
  if (modules.some((module) => assignments.some((row) => row.userId === userId && row.module === module && row.clientKey === ALL_CLIENTS))) return [];
  const candidates = [...new Set(assignments.filter((row) => modules.includes(row.module) && row.clientKey !== ALL_CLIENTS).map((row) => row.clientKey))];
  return candidates.filter((key) => !modules.some((module) => moduleSeesClient(module, key, userId, assignments)));
}

export type AlertPerson = { id: string; email: string; roleKeys: string[] };

/** Assigned handlers for the client and module. Nobody assigned, including All clients, means the whole module team. */
export function alertRecipients(input: {
  role: "UPDATES" | "DELIVERY" | "EMPTY" | "ACCOUNTANT";
  clientKey: string;
  people: AlertPerson[];
  assignments: Assignment[];
}): string[] {
  const team = input.people.filter((person) => person.roleKeys.includes(input.role));
  if (input.role !== "UPDATES" && input.role !== "DELIVERY") return team.map((person) => person.email);
  const key = normalizeClientKey(input.clientKey);
  const specific = input.assignments.filter((row) => row.module === input.role && row.clientKey === key);
  const everyone = input.assignments.filter((row) => row.module === input.role && row.clientKey === ALL_CLIENTS);
  if (!specific.length && !everyone.length) return team.map((person) => person.email);
  const ids = new Set([...specific, ...everyone].map((row) => row.userId));
  return team.filter((person) => ids.has(person.id)).map((person) => person.email);
}
