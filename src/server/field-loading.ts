import { cache } from "react";
import type { Principal } from "@/lib/permissions";
import { canConfirmFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { isoDate, nairobiToday } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { confirmLoadingIssues, containerSummary, daysSinceDo, doIssued, entryRegistered, fieldClientName, loadedByChoice, loadingEligible, loadingLate, trucksFromFields, undoLoadingIssue } from "@/lib/field-loading";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

const readyWhere = {
  entryStatus: "REGISTERED",
  AND: [{ officeEntryNumber: { not: null } }, { NOT: { officeEntryNumber: "" } }],
  doRecord: { is: { issued: true } },
};

export type FieldQueueRow = {
  id: string;
  blNumber: string;
  client: string;
  containers: string[];
  containerText: string;
  entryNumber: string;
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
  containers: { select: { number: true }, orderBy: { number: "asc" as const } },
  doRecord: { select: { issued: true, issuedAt: true } },
  fieldLoading: { include: { confirmedBy: { select: { name: true } } } },
};

function toRow(bl: {
  id: string;
  blNumber: string;
  officeClient: string | null;
  officeClientOther: string | null;
  officeEntryNumber: string | null;
  entryStatus: string | null;
  client: { name: string };
  consignee: { name: string };
  containers: { number: string }[];
  doRecord: { issued: boolean; issuedAt: Date | null } | null;
  fieldLoading: { loadedOn: Date; loadedByName: string; trucks: string; notes: string; confirmedAt: Date; confirmedBy: { name: string } } | null;
}, today: string): FieldQueueRow {
  const numbers = bl.containers.map((container) => container.number);
  const days = daysSinceDo(bl.doRecord?.issuedAt, today);
  return {
    id: bl.id,
    blNumber: bl.blNumber,
    client: fieldClientName({ officeClient: bl.officeClient, officeClientOther: bl.officeClientOther, clientName: bl.client.name, consigneeName: bl.consignee.name }),
    containers: numbers,
    containerText: containerSummary(numbers),
    entryNumber: (bl.officeEntryNumber || "").trim(),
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
    where: { ...readyWhere, fieldLoading: { is: null } },
    select: { id: true, blNumber: true },
  });
  await ensureFieldAlerts(pending);
  return pending.length;
});

export const listFieldLoading = cache(async (): Promise<{ pending: FieldQueueRow[]; delivered: FieldQueueRow[] }> => {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({
    where: readyWhere,
    include,
    orderBy: { doRecord: { issuedAt: "asc" } },
  });
  const mapped = rows
    .filter((row) => entryRegistered(row) && doIssued(row.doRecord))
    .map((row) => toRow(row, today));
  const pending = mapped.filter((row) => !row.loadedOn);
  const delivered = mapped.filter((row) => row.loadedOn).sort((a, b) => (b.confirmedAt?.getTime() || 0) - (a.confirmedAt?.getTime() || 0));
  await ensureFieldAlerts(pending.map((row) => ({ id: row.id, blNumber: row.blNumber })));
  return { pending, delivered };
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
