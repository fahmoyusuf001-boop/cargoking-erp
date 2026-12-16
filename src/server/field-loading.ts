import { cache } from "react";
import type { Principal } from "@/lib/permissions";
import { canConfirmFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { clockTime, isoDate, nairobiToday } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { awaitingDo, confirmLoadingIssues, containerSummary, daysSinceDo, fieldClientName, followUpIssues, loadedByChoice, loadingEligible, loadingLate, queueBucket, trucksFromFields, undoLoadingIssue } from "@/lib/field-loading";
import { shippingLineFromBl } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

/** Every registered entry, however old. No created-after cutoff. */
const registeredWhere = {
  entryStatus: "REGISTERED",
  AND: [{ officeEntryNumber: { not: null } }, { NOT: { officeEntryNumber: "" } }],
};

const issuedWhere = {
  ...registeredWhere,
  doRecord: { is: { issued: true } },
};

export type FieldFollowUp = {
  id: string;
  chasedAt: Date;
  chasedByName: string;
  note: string;
};

export type FieldQueueRow = {
  id: string;
  blNumber: string;
  client: string;
  containers: string[];
  containerText: string;
  entryNumber: string;
  entryRegisteredOn: string | null;
  daysSinceEntry: number | null;
  shippingLine: string;
  followUps: FieldFollowUp[];
  doDate: string | null;
  daysWaiting: number | null;
  late: boolean;
  loadedOn: string | null;
  loadedByName: string;
  trucks: string;
  notes: string;
  confirmedByName: string;
  confirmedAt: Date | null;
};

const include = {
  client: { select: { name: true } },
  consignee: { select: { name: true } },
  shippingLine: { select: { name: true } },
  containers: { select: { number: true }, orderBy: { number: "asc" as const } },
  doRecord: { select: { issued: true, issuedAt: true } },
  fieldLoading: { include: { confirmedBy: { select: { name: true } } } },
  doFollowUps: { orderBy: { chasedAt: "desc" as const }, select: { id: true, chasedAt: true, chasedByName: true, note: true } },
};

function toRow(bl: {
  id: string;
  blNumber: string;
  officeClient: string | null;
  officeClientOther: string | null;
  officeEntryNumber: string | null;
  entryStatus: string | null;
  entryRegisteredAt: Date | null;
  client: { name: string };
  consignee: { name: string };
  shippingLine: { name: string } | null;
  containers: { number: string }[];
  doRecord: { issued: boolean; issuedAt: Date | null } | null;
  doFollowUps: FieldFollowUp[];
  fieldLoading: { loadedOn: Date; loadedByName: string; trucks: string; notes: string; confirmedAt: Date; confirmedBy: { name: string } } | null;
}, today: string): FieldQueueRow {
  const numbers = bl.containers.map((container) => container.number);
  const days = daysSinceDo(bl.doRecord?.issuedAt, today);
  const sinceEntry = daysSinceDo(bl.entryRegisteredAt, today);
  return {
    id: bl.id,
    blNumber: bl.blNumber,
    client: fieldClientName({ officeClient: bl.officeClient, officeClientOther: bl.officeClientOther, clientName: bl.client.name, consigneeName: bl.consignee.name }),
    containers: numbers,
    containerText: containerSummary(numbers),
    entryNumber: (bl.officeEntryNumber || "").trim(),
    entryRegisteredOn: isoDate(bl.entryRegisteredAt),
    daysSinceEntry: sinceEntry,
    shippingLine: bl.shippingLine?.name || shippingLineFromBl(bl.blNumber) || "",
    followUps: bl.doFollowUps,
    doDate: isoDate(bl.doRecord?.issuedAt),
    daysWaiting: days,
    late: loadingLate(days),
    loadedOn: bl.fieldLoading ? isoDate(bl.fieldLoading.loadedOn) : null,
    loadedByName: bl.fieldLoading?.loadedByName || "",
    trucks: bl.fieldLoading?.trucks || "",
    notes: bl.fieldLoading?.notes || "",
    confirmedByName: bl.fieldLoading?.confirmedBy.name || "",
    confirmedAt: bl.fieldLoading?.confirmedAt ?? null,
  };
}

async function ensureFieldAlerts(pending: { id: string; blNumber: string }[]) {
  if (!pending.length) return;
  const open = await prisma.officeAlert.findMany({
    where: { module: "FIELD", kind: "LOADING_READY", status: "OPEN", blId: { in: pending.map((row) => row.id) } },
    select: { blId: true },
  });
  const have = new Set(open.map((alert) => alert.blId));
  const missing = pending.filter((row) => !have.has(row.id));
  if (!missing.length) return;
  await prisma.officeAlert.createMany({
    data: missing.map((row) => ({
      module: "FIELD",
      kind: "LOADING_READY",
      blId: row.id,
      status: "OPEN",
      message: `${row.blNumber} is ready for loading. The customs entry is registered and the D.O. is issued.`,
    })),
  });
}

export const countPendingFieldLoading = cache(async (): Promise<number> => {
  const pending = await prisma.billOfLading.findMany({
    where: { ...issuedWhere, fieldLoading: { is: null } },
    select: { id: true, blNumber: true },
  });
  await ensureFieldAlerts(pending);
  return pending.length;
});

export const listFieldLoading = cache(async (): Promise<{ awaiting: FieldQueueRow[]; pending: FieldQueueRow[]; delivered: FieldQueueRow[] }> => {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({ where: registeredWhere, include });
  const awaiting: FieldQueueRow[] = [];
  const pending: FieldQueueRow[] = [];
  const delivered: FieldQueueRow[] = [];
  for (const row of rows) {
    const bucket = queueBucket({
      entryStatus: row.entryStatus,
      officeEntryNumber: row.officeEntryNumber,
      issued: row.doRecord?.issued,
      loaded: Boolean(row.fieldLoading),
    });
    if (bucket === "out") continue;
    const mapped = toRow(row, today);
    if (bucket === "awaiting") awaiting.push(mapped);
    else if (bucket === "pending") pending.push(mapped);
    else delivered.push(mapped);
  }
  awaiting.sort((a, b) => (a.entryRegisteredOn || "9999").localeCompare(b.entryRegisteredOn || "9999"));
  pending.sort((a, b) => (a.doDate || "9999").localeCompare(b.doDate || "9999"));
  delivered.sort((a, b) => (b.confirmedAt?.getTime() || 0) - (a.confirmedAt?.getTime() || 0));
  await ensureFieldAlerts(pending.map((row) => ({ id: row.id, blNumber: row.blNumber })));
  return { awaiting, pending, delivered };
});

export async function fieldStaff() {
  return prisma.user.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

function noon(iso: string): Date {
  return new Date(`${iso}T12:00:00.000Z`);
}

export async function logDoFollowUp(actor: Principal, fields: Record<string, string>) {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Logging a follow-up is for the field team, Transport, Admin or Super Admin.", 403);
  const bl = await prisma.billOfLading.findUnique({
    where: { id: fields.blId || "" },
    select: { id: true, blNumber: true, entryStatus: true, officeEntryNumber: true, doRecord: { select: { issued: true } } },
  });
  if (!bl) throw new OfficeError("BL not found", 404);
  if (!awaitingDo({ entryStatus: bl.entryStatus, officeEntryNumber: bl.officeEntryNumber, issued: bl.doRecord?.issued })) {
    throw new OfficeError("This file is not waiting for a D.O.");
  }
  const chasedBy = (fields.chasedByName || actor.name).trim();
  const issues = followUpIssues({ chasedAt: fields.chasedAt, chasedBy, note: fields.note });
  if (issues.length) throw new OfficeError(issues[0]);
  const when = clockTime(fields.chasedAt || "");
  if (!when) throw new OfficeError("Follow-up date and time are required");
  const note = fields.note.trim();
  const saved = await prisma.fieldDoFollowUp.create({
    data: {
      blId: bl.id,
      chasedAt: when,
      chasedByName: chasedBy,
      chasedById: chasedBy === actor.name ? actor.id : null,
      note,
      recordedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "FieldDoFollowUp",
    entityId: saved.id,
    blId: bl.id,
    module: "TRANSPORT",
    summary: `D.O. follow-up on ${bl.blNumber} by ${chasedBy}: ${note}`,
  });
}

export async function confirmFieldLoading(actor: Principal, fields: Record<string, string>) {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Confirming a load is for the field team, Transport, Admin or Super Admin.", 403);
  const bl = await prisma.billOfLading.findUnique({
    where: { id: fields.blId || "" },
    include: { doRecord: true, fieldLoading: true, containers: { select: { number: true } } },
  });
  if (!bl) throw new OfficeError("BL not found", 404);
  if (bl.fieldLoading) throw new OfficeError("This BL is already marked loaded");
  if (!loadingEligible({ entryStatus: bl.entryStatus, officeEntryNumber: bl.officeEntryNumber, issued: bl.doRecord?.issued, loaded: false })) {
    throw new OfficeError("This BL is not ready for loading. It needs a registered entry and an issued D.O.");
  }
  const staff = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true } });
  const who = loadedByChoice(fields, staff);
  const today = nairobiToday();
  const issues = confirmLoadingIssues({ loadedOn: fields.loadedOn, loadedBy: who.name, today });
  if (issues.length) throw new OfficeError(issues[0]);
  const loadedOn = isoDate(fields.loadedOn);
  if (!loadedOn) throw new OfficeError("Loading date is required");
  const trucks = trucksFromFields(fields);
  const notes = (fields.notes || "").trim();
  const saved = await prisma.fieldLoading.create({
    data: {
      blId: bl.id,
      loadedOn: noon(loadedOn),
      loadedByName: who.name,
      loadedById: who.userId,
      trucks,
      notes,
      confirmedById: actor.id,
    },
  });
  await prisma.officeAlert.updateMany({
    where: { blId: bl.id, kind: "LOADING_READY", status: "OPEN" },
    data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "FieldLoading",
    entityId: saved.id,
    blId: bl.id,
    module: "TRANSPORT",
    summary: `Field loading confirmed for ${bl.blNumber} on ${loadedOn} by ${who.name}`,
    after: { loadedOn, loadedByName: who.name, trucks, notes },
  });
}

export async function undoFieldLoading(actor: Principal, fields: Record<string, string>) {
  if (!canUndoFieldLoading(actor)) throw new OfficeError("Only an Admin or Super Admin can undo a loading confirmation.", 403);
  const reasonIssue = undoLoadingIssue(fields.reason);
  if (reasonIssue) throw new OfficeError(reasonIssue);
  const reason = fields.reason.trim();
  const row = await prisma.fieldLoading.findUnique({
    where: { blId: fields.blId || "" },
    include: { bl: { select: { id: true, blNumber: true } }, confirmedBy: { select: { name: true } } },
  });
  if (!row) throw new OfficeError("This BL is not marked loaded", 404);
  await prisma.fieldLoading.delete({ where: { id: row.id } });
  const open = await prisma.officeAlert.findFirst({ where: { blId: row.blId, kind: "LOADING_READY", status: "OPEN" }, select: { id: true } });
  if (!open) {
    await prisma.officeAlert.create({
      data: {
        module: "FIELD",
        kind: "LOADING_READY",
        blId: row.blId,
        status: "OPEN",
        message: `${row.bl.blNumber} is back in Pending Loading. The confirmation was undone.`,
      },
    });
  }
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "FieldLoading",
    entityId: row.id,
    blId: row.blId,
    module: "TRANSPORT",
    summary: `Field loading undone for ${row.bl.blNumber}. Reason: ${reason}`,
    before: {
      loadedOn: isoDate(row.loadedOn),
      loadedByName: row.loadedByName,
      trucks: row.trucks,
      notes: row.notes,
      confirmedBy: row.confirmedBy.name,
      confirmedAt: row.confirmedAt.toISOString(),
    },
    after: { reason },
  });
}
