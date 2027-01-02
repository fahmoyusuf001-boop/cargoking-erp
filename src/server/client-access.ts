import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { permissionsFor, type Principal } from "@/lib/permissions";
import {
  ALL_CLIENTS,
  asAssignments,
  canSeeClient,
  clientAccessKey,
  deliveryClientLimit,
  deliveryLimitAllows,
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

function onlyTheseClients(keys: string[]): Prisma.BillOfLadingWhereInput {
  const standard = keys.filter((key) => key !== "OTHER" && !key.startsWith("OTHER:"));
  const others = keys.filter((key) => key.startsWith("OTHER:")).map((key) => key.slice("OTHER:".length).trim()).filter(Boolean);
  const plainOther = keys.includes("OTHER");
  const ors: Prisma.BillOfLadingWhereInput[] = [];
  if (standard.length) ors.push({ officeClient: { in: standard } });
  for (const name of others) ors.push({ officeClient: "OTHER", officeClientOther: { equals: name, mode: "insensitive" } });
  if (plainOther) ors.push({ officeClient: "OTHER", OR: [{ officeClientOther: null }, { officeClientOther: "" }] });
  if (!ors.length) return { id: { in: [] } };
  return { OR: ors };
}

const assignmentRows = cache(() => prisma.clientAssignment.findMany({ select: { userId: true, module: true, clientKey: true } }));

export async function officeAccessWhere(user: Principal, scope: AccessScope = "any"): Promise<Prisma.BillOfLadingWhereInput> {
  const modules = modulesFor(user, scope);
  if (modules === "all") return {};
  const rows = await assignmentRows();
  const assignments = asAssignments(rows);
  const limit = deliveryClientLimit(user, scope, assignments);
  if (limit === "all") return {};
  if (Array.isArray(limit)) return onlyTheseClients(limit);
  if (modules === "none") return { id: { in: [] } };
  const denied = deniedClientKeys(user.id, modules, assignments);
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
  const rows = await assignmentRows();
  const assignments = asAssignments(rows);
  const limit = deliveryClientLimit(user, scope, assignments);
  if (limit === "all") return true;
  if (Array.isArray(limit)) return deliveryLimitAllows(limit, officeClient, other);
  if (modules === "none") return false;
  return canSeeClient({
    unrestricted: false,
    modules,
    userId: user.id,
    clientKey: clientAccessKey(officeClient, other),
    assignments,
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

export const viewerPrincipal = cache(async (actorId: string): Promise<Principal | null> => {
  const user = await prisma.user.findUnique({ where: { id: actorId }, include: { roles: { include: { role: { include: { grants: true } } } }, userPermissions: true } });
  if (!user || user.deletedAt) return null;
  const roleKeys = user.roles.map((row) => row.role.key);
  const grants = [...new Set([
    ...user.roles.flatMap((row) => row.role.grants.map((grant) => grant.key)),
    ...user.userPermissions.map((grant) => grant.key),
  ])];
  return { id: user.id, name: user.name, email: user.email, roleKeys, permissions: permissionsFor(roleKeys), updatesEditor: user.updatesEditor, ownFleetAllocator: user.ownFleetAllocator, sparesManager: user.sparesManager, jobCardClerk: user.jobCardClerk, grants };
});

export function parseClientList(value: string): string[] {
  return [...new Set(value.split(/[,;\n]/).map((item) => normalizeClientKey(item)).filter((item) => item && item !== ALL_CLIENTS || item === ALL_CLIENTS))].filter(Boolean);
}
