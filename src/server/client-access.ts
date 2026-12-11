import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { permissionsFor, type Principal } from "@/lib/permissions";
import {
  ALL_CLIENTS,
  asAssignments,
  canSeeClient,
  clientAccessKey,
  deniedClientKeys,
  normalizeClientKey,
  unrestrictedClientAccess,
  userClientModules,
  type ClientModule,
} from "@/lib/client-access";
import { STATEMENT_CLIENTS } from "@/lib/office";

export type AccessScope = "any" | ClientModule;

const known = new Set<string>(STATEMENT_CLIENTS);

function modulesFor(user: Principal, scope: AccessScope): ClientModule[] | "all" | "none" {
  if (unrestrictedClientAccess(user)) return "all";
  const have = userClientModules(user.roleKeys);
  if (scope === "any") return have.length ? have : "all";
  if (!have.includes(scope)) return "none";
  return [scope];
}

export async function officeAccessWhere(user: Principal, scope: AccessScope = "any"): Promise<Prisma.BillOfLadingWhereInput> {
  const modules = modulesFor(user, scope);
  if (modules === "all") return {};
  if (modules === "none") return { id: { in: [] } };
  const rows = await prisma.clientAssignment.findMany({ select: { userId: true, module: true, clientKey: true } });
  const denied = deniedClientKeys(user.id, modules, asAssignments(rows));
  if (!denied.length) return {};
  const standard = denied.filter((key) => known.has(key as (typeof STATEMENT_CLIENTS)[number]));
  const others = denied.filter((key) => key.startsWith("OTHER:")).map((key) => key.slice("OTHER:".length).trim());
  const plainOther = denied.includes("OTHER");
  const ors: Prisma.BillOfLadingWhereInput[] = [];
  if (standard.length) ors.push({ officeClient: { in: standard } });
  for (const name of others) ors.push({ officeClient: "OTHER", officeClientOther: { equals: name, mode: "insensitive" } });
  if (plainOther) ors.push({ officeClient: "OTHER", OR: [{ officeClientOther: null }, { officeClientOther: "" }] });
  if (!ors.length) return {};
  return { NOT: { OR: ors } };
}

export async function fileIsVisible(user: Principal, officeClient: string | null | undefined, other: string | null | undefined, scope: AccessScope = "any"): Promise<boolean> {
  const modules = modulesFor(user, scope);
  if (modules === "all") return true;
  if (modules === "none") return false;
  const rows = await prisma.clientAssignment.findMany({ select: { userId: true, module: true, clientKey: true } });
  return canSeeClient({
    unrestricted: false,
    modules,
    userId: user.id,
    clientKey: clientAccessKey(officeClient, other),
    assignments: asAssignments(rows),
  });
}

export async function visibleFileId(user: Principal, blId: string, scope: AccessScope = "any"): Promise<string | null> {
  const bl = await prisma.billOfLading.findFirst({
    where: { OR: [{ id: blId }, { blNumber: blId }] },
    select: { id: true, officeClient: true, officeClientOther: true },
  });
  if (!bl || !(await fileIsVisible(user, bl.officeClient, bl.officeClientOther, scope))) return null;
  return bl.id;
}

export async function viewerPrincipal(actorId: string): Promise<Principal | null> {
  const user = await prisma.user.findUnique({ where: { id: actorId }, include: { roles: { include: { role: true } } } });
  if (!user || user.deletedAt) return null;
  const roleKeys = user.roles.map((row) => row.role.key);
  return { id: user.id, name: user.name, email: user.email, roleKeys, permissions: permissionsFor(roleKeys), updatesEditor: user.updatesEditor };
}

export function parseClientList(value: string): string[] {
  return [...new Set(value.split(/[,;\n]/).map((item) => normalizeClientKey(item)).filter((item) => item && item !== ALL_CLIENTS || item === ALL_CLIENTS))].filter(Boolean);
}
