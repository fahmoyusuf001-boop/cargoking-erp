import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import { clientLabel, POP_SLOT } from "@/lib/office";
import { displayBlNumber } from "@/lib/field-loading";
import { isAdmin } from "@/lib/permissions";
import type { Principal } from "@/lib/permissions";
import { normalizeEmail } from "@/lib/email-policy";
import { findUserByEmail } from "@/lib/users";
import { OfficeError } from "@/server/office-store";
import { ROLE_PRESETS, permissionsFor } from "@/lib/permissions";
import {
  CLIENT_SIGNUP_ROLE,
  clientSignupIssues,
  isClientUser,
  releaseView,
  scopeAllows,
  type ReleaseView,
} from "@/lib/client-portal";

export type ClientReleaseRow = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  container: string;
  dischargeLabel: string;
  entryLabel: string;
  badge: ReleaseView["badge"];
  steps: ReleaseView["steps"];
  filter: ReleaseView["filter"];
};

function assertAdmin(actor: Principal) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can manage client portal accounts", 403);
}

export async function signupClient(input: { name: string; email: string; password: string; phone?: string; company: string; follow?: string }) {
  const issues = clientSignupIssues(input);
  if (issues.length) throw new OfficeError(issues[0]);
  const email = normalizeEmail(input.email);
  if (await findUserByEmail(email)) throw new OfficeError("That email is already registered");
  const note = [input.company.trim(), (input.follow || "").trim()].filter(Boolean).join(" · ") || null;
  await prisma.user.create({
    data: {
      email,
      name: input.name.trim(),
      phone: (input.phone || "").trim() || null,
      passwordHash: await bcrypt.hash(input.password, 10),
      active: false,
      requestedRoleKey: CLIENT_SIGNUP_ROLE,
      clientRequestNote: note,
      requestedClients: input.company.trim(),
    },
  });
}

export async function listClientPortalUsers() {
  return prisma.user.findMany({
    where: { deletedAt: null, OR: [{ requestedRoleKey: CLIENT_SIGNUP_ROLE }, { roles: { some: { role: { key: CLIENT_SIGNUP_ROLE } } } }] },
    include: { portalAccess: { include: { client: true, consignee: true } }, roles: { include: { role: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function portalScopeChoices() {
  const [clients, consignees] = await Promise.all([
    prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.consignee.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { clients, consignees };
}

async function replaceScope(userId: string, clientIds: string[], consigneeIds: string[]) {
  const clients = [...new Set(clientIds.filter(Boolean))];
  const consignees = [...new Set(consigneeIds.filter(Boolean))];
  if (!clients.length && !consignees.length) throw new OfficeError("Assign at least one client or consignee");
  await prisma.clientPortalAccess.deleteMany({ where: { userId } });
  await prisma.clientPortalAccess.createMany({
    data: [
      ...clients.map((clientId) => ({ userId, clientId })),
      ...consignees.map((consigneeId) => ({ userId, consigneeId })),
    ],
  });
}

export async function approveClientPortal(actor: Principal, userId: string, clientIds: string[], consigneeIds: string[]) {
  assertAdmin(actor);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.requestedRoleKey !== CLIENT_SIGNUP_ROLE) throw new OfficeError("Client request not found", 404);
  await replaceScope(userId, clientIds, consigneeIds);
  const preset = ROLE_PRESETS.find((role) => role.key === CLIENT_SIGNUP_ROLE)!;
  const role = await prisma.role.upsert({
    where: { key: preset.key },
    update: { name: preset.name, description: preset.description },
    create: { key: preset.key, name: preset.name, description: preset.description, system: true },
  });
  const grants = permissionsFor([preset.key]);
  for (const [moduleKey, permission] of Object.entries(grants)) {
    await prisma.rolePermission.upsert({
      where: { roleId_module: { roleId: role.id, module: moduleKey as never } },
      update: { canView: permission.view, canEdit: permission.edit },
      create: { roleId: role.id, module: moduleKey as never, canView: permission.view, canEdit: permission.edit },
    });
  }
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId, roleId: role.id } },
    update: {},
    create: { userId, roleId: role.id },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { active: true, portalSuspended: false, signupRejectReason: null, sessionVersion: { increment: 1 } },
  });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, summary: `Approved client portal access for ${user.email}` });
}

function isClientPortalAccount(user: { requestedRoleKey?: string | null; roles: { role: { key: string } }[] }): boolean {
  const keys = user.roles.map((row) => row.role.key);
  if (keys.some((key) => key !== CLIENT_SIGNUP_ROLE)) return false;
  return user.requestedRoleKey === CLIENT_SIGNUP_ROLE || keys.includes(CLIENT_SIGNUP_ROLE);
}

export async function deleteClientPortalAccount(actor: Principal, userId: string) {
  assertAdmin(actor);
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!user || user.deletedAt) throw new OfficeError("Client portal account not found", 404);
  if (!isClientPortalAccount(user)) throw new OfficeError("Only a client portal account can be deleted here", 403);
  await prisma.clientPortalAccess.deleteMany({ where: { userId } });
  await prisma.user.delete({ where: { id: userId } });
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "User",
    entityId: userId,
    summary: `Deleted client portal account ${user.email}`,
    before: { email: user.email, requestedRoleKey: user.requestedRoleKey, active: user.active, portalSuspended: user.portalSuspended },
  });
}

export async function rejectClientPortal(actor: Principal, userId: string) {
  assertAdmin(actor);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.requestedRoleKey !== CLIENT_SIGNUP_ROLE) throw new OfficeError("Client request not found", 404);
  await prisma.user.update({ where: { id: userId }, data: { active: false, signupRejectReason: "Rejected", sessionVersion: { increment: 1 } } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, summary: `Rejected client portal request for ${user.email}` });
}

export async function updateClientPortalScope(actor: Principal, userId: string, clientIds: string[], consigneeIds: string[]) {
  assertAdmin(actor);
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!user?.roles.some((row) => row.role.key === CLIENT_SIGNUP_ROLE)) throw new OfficeError("Client portal user not found", 404);
  await replaceScope(userId, clientIds, consigneeIds);
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, summary: `Updated client portal scope for ${user.email}` });
}

export async function setClientPortalSuspended(actor: Principal, userId: string, suspended: boolean) {
  assertAdmin(actor);
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
  if (!user?.roles.some((row) => row.role.key === CLIENT_SIGNUP_ROLE)) throw new OfficeError("Client portal user not found", 404);
  await prisma.user.update({
    where: { id: userId },
    data: { active: !suspended, portalSuspended: suspended, sessionVersion: { increment: 1 } },
  });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, summary: `${suspended ? "Suspended" : "Restored"} client portal access for ${user.email}` });
}

export async function clientScope(userId: string) {
  const rows = await prisma.clientPortalAccess.findMany({ where: { userId }, select: { clientId: true, consigneeId: true } });
  return {
    clientIds: rows.map((row) => row.clientId).filter((id): id is string => Boolean(id)),
    consigneeIds: rows.map((row) => row.consigneeId).filter((id): id is string => Boolean(id)),
  };
}

export async function listClientRelease(user: Principal, query: { q?: string; filter?: string }): Promise<ClientReleaseRow[]> {
  if (!isClientUser(user)) throw new OfficeError("Client portal only", 403);
  const scope = await clientScope(user.id);
  if (!scope.clientIds.length && !scope.consigneeIds.length) return [];
  const files = await prisma.billOfLading.findMany({
    where: {
      closedAt: null,
      OR: [
        ...(scope.clientIds.length ? [{ clientId: { in: scope.clientIds } }] : []),
        ...(scope.consigneeIds.length ? [{ consigneeId: { in: scope.consigneeIds } }] : []),
      ],
    },
    select: {
      id: true,
      blNumber: true,
      clientId: true,
      consigneeId: true,
      officeClient: true,
      officeClientOther: true,
      dischargeDate: true,
      dischargeStatus: true,
      entryStatus: true,
      officeEntryNumber: true,
      client: { select: { name: true } },
      consignee: { select: { name: true } },
      containers: { select: { number: true, dischargeDate: true }, orderBy: { number: "asc" } },
      doRecord: { select: { paid: true, issued: true } },
      payments: { where: { kind: "DO" }, select: { status: true }, orderBy: { createdAt: "desc" }, take: 1 },
      attachments: { where: { slotKey: POP_SLOT, superseded: false, missingNote: null }, select: { id: true }, take: 1 },
      fieldLoadings: { select: { id: true, lines: { select: { containerNumber: true } } } },
    },
    orderBy: { blNumber: "asc" },
  });

  const needle = (query.q || "").trim().toLowerCase();
  const rows: ClientReleaseRow[] = [];
  for (const file of files) {
    if (!scopeAllows(file, scope)) continue;
    const loadedNumbers = new Set(file.fieldLoadings.flatMap((loading) => loading.lines.map((line) => line.containerNumber.replace(/\s+/g, "").toUpperCase())));
    const wholeLoaded = file.fieldLoadings.some((loading) => loading.lines.length === 0);
    const containers = file.containers.length ? file.containers : [{ number: "—", dischargeDate: file.dischargeDate }];
    for (const container of containers) {
      const key = container.number.replace(/\s+/g, "").toUpperCase();
      const loaded = wholeLoaded || loadedNumbers.has(key);
      const view = releaseView({
        dischargeDate: isoDate(container.dischargeDate || file.dischargeDate),
        discharged: file.dischargeStatus === "DISCHARGED" || Boolean(container.dischargeDate || file.dischargeDate),
        entryStatus: file.entryStatus,
        officeEntryNumber: file.officeEntryNumber,
        paymentStatus: file.payments[0]?.status || null,
        doPaid: Boolean(file.doRecord?.paid),
        popAttached: file.attachments.length > 0,
        doIssued: Boolean(file.doRecord?.issued),
        loaded,
        delivered: loaded,
      });
      const row: ClientReleaseRow = {
        id: `${file.id}:${container.number}`,
        blNumber: displayBlNumber(file.blNumber),
        client: clientLabel(file.officeClient, file.officeClientOther) || file.client.name,
        consignee: file.consignee.name,
        container: container.number,
        dischargeLabel: view.dischargeLabel,
        entryLabel: view.entryLabel,
        badge: view.badge,
        steps: view.steps,
        filter: view.filter,
      };
      const hay = `${row.blNumber} ${row.container} ${row.client} ${row.consignee}`.toLowerCase();
      if (needle && !hay.includes(needle)) continue;
      if (query.filter && query.filter !== "all" && row.filter !== query.filter) continue;
      rows.push(row);
    }
  }
  return rows;
}

export async function changeOwnPassword(user: Principal, current: string, next: string) {
  if (next.length < 8) throw new OfficeError("Password must be at least 8 characters");
  const row = await prisma.user.findUnique({ where: { id: user.id } });
  if (!row || !(await bcrypt.compare(current, row.passwordHash))) throw new OfficeError("Current password is wrong");
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(next, 10), sessionVersion: { increment: 1 } },
  });
}
