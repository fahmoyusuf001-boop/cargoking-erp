import { cache } from "react";
import type { Principal } from "@/lib/permissions";
import { canConfirmFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { clockTime, isoDate, nairobiToday } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { alreadyLoadedIssue, confirmLoadingIssues, containerSelectionIssue, containerSummary, containerWeightLabel, daysSinceDo, displayBlNumber, fieldClearancePlace, fieldClientName, fieldConsigneeName, fieldShippingLine, followUpIssues, loadCovered, loadedByChoice, loadingEligible, loadingLate, matchListedTruck, missingPiece, normalizeOtherTruckPlate, pickedContainers, queueBucket, registeredTruckId, truckChoiceIssue, truckRecordText, trucksFromFields, undoLoadingIssue, waitingSince } from "@/lib/field-loading";
import { containerSummary as containerSizeBadge, destinationLabel } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

/** Every registered entry, however old. No created-after cutoff. */
const registeredWhere = {
  entryStatus: "REGISTERED",
  AND: [{ officeEntryNumber: { not: null } }, { NOT: { officeEntryNumber: "" } }],
};

const boardWhere = {
  OR: [
    { gateInDate: { not: null } },
    { dischargeDate: { not: null } },
    { containers: { some: { OR: [{ gatedInDate: { not: null } }, { dischargeDate: { not: null } }] } } },
  ],
};

/** Issued the same way as Delivery Order → D.O Issued, plus every registered entry. No created-after cutoff. */
const queueWhere = {
  OR: [
    registeredWhere,
    { AND: [{ doRecord: { is: { issued: true } } }, boardWhere] },
  ],
};

const issuedWhere = {
  ...registeredWhere,
  doRecord: { is: { issued: true } },
  ...boardWhere,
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
  containerBadge: string;
  client: string;
  consignee: string;
  destination: string;
  containers: string[];
  containerLabels: string[];
  containerText: string;
  entryNumber: string;
  entryRegisteredOn: string | null;
  daysSinceEntry: number | null;
  waitingSince: string | null;
  missing: "do" | "entry" | null;
  shippingLine: string;
  followUps: FieldFollowUp[];
  doDate: string | null;
  daysWaiting: number | null;
  late: boolean;
  loadedOn: string | null;
  loadedByName: string;
  trucks: string;
  truckLines: { plate: string; ownerName: string; source: string; truckId: string | null }[];
  notes: string;
  transportCompany: string;
  confirmedByName: string;
  confirmedAt: Date | null;
  portDate: string | null;
  portEstimated: boolean;
  locationKey: string;
  location: string;
};

const include = {
  client: { select: { name: true } },
  consignee: { select: { name: true } },
  shippingLine: { select: { name: true } },
  containers: { select: { number: true, size: true, containerType: true, weightKg: true, gatedInDate: true, gateEstimated: true, dischargeDate: true, dischargeEstimated: true }, orderBy: { number: "asc" as const } },
  doRecord: { select: { issued: true, issuedAt: true } },
  fieldLoadings: { include: { confirmedBy: { select: { name: true } }, lines: true }, orderBy: { confirmedAt: "desc" as const } },
  doFollowUps: { orderBy: { chasedAt: "desc" as const }, select: { id: true, chasedAt: true, chasedByName: true, note: true } },
};

function toRow(bl: {
  id: string;
  blNumber: string;
  officeClient: string | null;
  officeClientOther: string | null;
  officeEntryNumber: string | null;
  entryStatus: string | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  cfsOrPort?: string | null;
  finalDestinationTown?: string | null;
  entryRegisteredAt: Date | null;
  gateInDate: Date | null;
  gateEstimated?: boolean;
  dischargeDate: Date | null;
  dischargeEstimated?: boolean;
  client: { name: string };
  consignee: { name: string };
  shippingLine: { name: string } | null;
  containers: { number: string; size?: string | null; containerType?: string | null; weightKg?: { toString(): string } | number | null; gatedInDate: Date | null; gateEstimated?: boolean; dischargeDate: Date | null; dischargeEstimated?: boolean }[];
  doRecord: { issued: boolean; issuedAt: Date | null } | null;
  doFollowUps: FieldFollowUp[];
  fieldLoadings: { loadedOn: Date; loadedByName: string; trucks: string; notes: string; transportCompany: string; confirmedAt: Date; confirmedBy: { name: string }; lines: { containerNumber: string; plate: string; ownerName?: string | null; source?: string | null; truckId?: string | null }[] }[];
}, today: string): FieldQueueRow {
  const numbers = bl.containers.map((container) => container.number);
  const weightOf = (number: string) => bl.containers.find((container) => container.number === number)?.weightKg;
  const loadings = bl.fieldLoadings;
  const packs = loadings.map((loading) => ({ legacy: loading.lines.length === 0, containers: loading.lines.map((line) => line.containerNumber) }));
  const covered = loadCovered(numbers, packs);
  const done = new Set(packs.flatMap((loading) => loading.legacy ? numbers : loading.containers).map((number) => number.replace(/\s+/g, "").toUpperCase()));
  const openNumbers = covered || !numbers.length ? numbers : numbers.filter((number) => !done.has(number.replace(/\s+/g, "").toUpperCase()));
  const latest = loadings[0];
  const facts = {
    entryStatus: bl.entryStatus,
    officeEntryNumber: bl.officeEntryNumber,
    issued: bl.doRecord?.issued,
    issuedAt: bl.doRecord?.issuedAt,
    entryRegisteredAt: bl.entryRegisteredAt,
    gateInDate: bl.gateInDate,
    dischargeDate: bl.dischargeDate,
    containers: bl.containers,
  };
  const place = fieldClearancePlace(bl);
  const days = daysSinceDo(bl.doRecord?.issuedAt, today);
  const sinceEntry = daysSinceDo(bl.entryRegisteredAt, today);
  const since = waitingSince(facts);
  return {
    id: bl.id,
    blNumber: displayBlNumber(bl.blNumber),
    containerBadge: containerSizeBadge(bl.containers),
    client: fieldClientName({ officeClient: bl.officeClient, officeClientOther: bl.officeClientOther, clientName: bl.client.name }),
    consignee: fieldConsigneeName(bl.consignee.name),
    destination: destinationLabel(bl.finalDestinationTown),
    containers: openNumbers,
    containerLabels: openNumbers.map((number) => containerWeightLabel(number, weightOf(number) == null ? null : Number(weightOf(number)))),
    containerText: containerSummary((covered ? numbers : openNumbers).map((number) => ({ number, weightKg: weightOf(number) == null ? null : Number(weightOf(number)) }))),
    entryNumber: (bl.officeEntryNumber || "").trim(),
    entryRegisteredOn: isoDate(bl.entryRegisteredAt),
    daysSinceEntry: sinceEntry,
    waitingSince: since,
    missing: missingPiece(facts),
    shippingLine: fieldShippingLine(bl.shippingLine?.name),
    followUps: bl.doFollowUps,
    doDate: isoDate(bl.doRecord?.issuedAt),
    daysWaiting: days,
    late: loadingLate(queueBucket({ ...facts, loaded: covered }) === "awaiting" ? (since ? daysSinceDo(since, today) : null) : days),
    loadedOn: latest ? isoDate(latest.loadedOn) : null,
    loadedByName: [...new Set(loadings.map((loading) => loading.loadedByName).filter(Boolean))].join(", "),
    truckLines: loadings.flatMap((loading) => loading.lines.map((line) => ({
      plate: line.plate,
      ownerName: line.ownerName || "",
      source: line.source || "",
      truckId: line.truckId ?? null,
    })).filter((line) => line.plate)),
    trucks: loadings.flatMap((loading) => loading.lines.map((line) => truckRecordText(line)).filter(Boolean)).join(", ") || loadings.map((loading) => loading.trucks).filter(Boolean).join("; "),
    notes: loadings.map((loading) => loading.notes).filter(Boolean).join(" · "),
    transportCompany: [...new Set(loadings.map((loading) => loading.transportCompany).filter(Boolean))].join(", "),
    confirmedByName: latest?.confirmedBy.name || "",
    confirmedAt: latest?.confirmedAt ?? null,
    locationKey: place.key,
    location: place.label,
    ...portStamp(bl),
  };
}

function portStamp(bl: { gateInDate: Date | null; gateEstimated?: boolean; dischargeDate: Date | null; dischargeEstimated?: boolean; containers: { gatedInDate: Date | null; gateEstimated?: boolean; dischargeDate: Date | null; dischargeEstimated?: boolean }[] }): { portDate: string | null; portEstimated: boolean } {
  const marks = [
    ...bl.containers.map((container) => ({ date: isoDate(container.dischargeDate), estimated: Boolean(container.dischargeEstimated) })),
    ...bl.containers.map((container) => ({ date: isoDate(container.gatedInDate), estimated: Boolean(container.gateEstimated) })),
    { date: isoDate(bl.dischargeDate), estimated: Boolean(bl.dischargeEstimated) },
    { date: isoDate(bl.gateInDate), estimated: Boolean(bl.gateEstimated) },
  ].filter((mark) => mark.date);
  const earliest = marks.sort((a, b) => (a.date || "").localeCompare(b.date || ""))[0];
  return { portDate: earliest?.date || null, portEstimated: Boolean(earliest?.estimated) };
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
  const rows = await prisma.billOfLading.findMany({
    where: issuedWhere,
    select: { id: true, blNumber: true, containers: { select: { number: true } }, fieldLoadings: { select: { lines: { select: { containerNumber: true } } } } },
  });
  const pending = rows.filter((row) => !loadCovered(row.containers.map((container) => container.number), row.fieldLoadings.map((loading) => ({ legacy: loading.lines.length === 0, containers: loading.lines.map((line) => line.containerNumber) }))));
  void ensureFieldAlerts(pending).catch((error) => {
    console.warn("Field loading alert failed.", error instanceof Error ? error.message : error);
  });
  return pending.length;
});

export const listFieldLoading = cache(async (): Promise<{ awaiting: FieldQueueRow[]; pending: FieldQueueRow[]; delivered: FieldQueueRow[] }> => {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({ where: queueWhere, include });
  const awaiting: FieldQueueRow[] = [];
  const pending: FieldQueueRow[] = [];
  const delivered: FieldQueueRow[] = [];
  for (const row of rows) {
    const bucket = queueBucket({
      entryStatus: row.entryStatus,
      officeEntryNumber: row.officeEntryNumber,
      issued: row.doRecord?.issued,
      gateInDate: row.gateInDate,
      dischargeDate: row.dischargeDate,
      containers: row.containers,
      loaded: loadCovered(row.containers.map((container) => container.number), row.fieldLoadings.map((loading) => ({ legacy: loading.lines.length === 0, containers: loading.lines.map((line) => line.containerNumber) }))),
    });
    if (bucket === "out") continue;
    const mapped = toRow(row, today);
    if (bucket === "awaiting") awaiting.push(mapped);
    else if (bucket === "pending") pending.push(mapped);
    else delivered.push(mapped);
  }
  awaiting.sort((a, b) => (a.waitingSince || "9999").localeCompare(b.waitingSince || "9999"));
  pending.sort((a, b) => (a.doDate || "9999").localeCompare(b.doDate || "9999"));
  delivered.sort((a, b) => (b.confirmedAt?.getTime() || 0) - (a.confirmedAt?.getTime() || 0));
  void ensureFieldAlerts(pending.map((row) => ({ id: row.id, blNumber: row.blNumber }))).catch((error) => {
    console.warn("Field loading alert failed.", error instanceof Error ? error.message : error);
  });
  return { awaiting, pending, delivered };
});

export async function fieldTruckChoices() {
  const rows = await prisma.truck.findMany({ select: { id: true, registration: true, status: true, ownerCompany: true, transporterName: true }, orderBy: { registration: "asc" } });
  return rows
    .sort((left, right) => Number(right.status === "AVAILABLE") - Number(left.status === "AVAILABLE") || left.registration.localeCompare(right.registration))
    .map((truck) => ({ id: truck.id, plate: truck.registration, label: [truck.ownerCompany || truck.transporterName || "", truck.status === "AVAILABLE" ? "Active" : truck.status].filter(Boolean).join(" · ") }));
}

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
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Logging a follow-up needs Delivery Order access, or Admin or Super Admin.", 403);
  const bl = await prisma.billOfLading.findUnique({
    where: { id: fields.blId || "" },
    select: {
      id: true,
      blNumber: true,
      entryStatus: true,
      officeEntryNumber: true,
      entryRegisteredAt: true,
      gateInDate: true,
      dischargeDate: true,
      doRecord: { select: { issued: true, issuedAt: true } },
      containers: { select: { gatedInDate: true, dischargeDate: true } },
    },
  });
  if (!bl) throw new OfficeError("BL not found", 404);
  if (queueBucket({
    entryStatus: bl.entryStatus,
    officeEntryNumber: bl.officeEntryNumber,
    issued: bl.doRecord?.issued,
    gateInDate: bl.gateInDate,
    dischargeDate: bl.dischargeDate,
    containers: bl.containers,
    loaded: false,
  }) !== "awaiting") {
    throw new OfficeError("This file is not waiting for a D.O. or an entry.");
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

export async function confirmFieldLoading(actor: Principal, fields: Record<string, string>): Promise<{ complete: boolean }> {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Confirming a load needs Delivery Order access, or Admin or Super Admin.", 403);
  const bl = await prisma.billOfLading.findUnique({
    where: { id: fields.blId || "" },
    include: { doRecord: true, fieldLoadings: { include: { lines: true } }, containers: { select: { number: true, gatedInDate: true, dischargeDate: true } } },
  });
  if (!bl) throw new OfficeError("BL not found", 404);
  const recorded = bl.containers.map((container) => container.number);
  const loadedNumbers = bl.fieldLoadings.flatMap((loading) => loading.lines.length ? loading.lines.map((line) => line.containerNumber) : recorded);
  if (loadCovered(recorded, bl.fieldLoadings.map((loading) => ({ legacy: loading.lines.length === 0, containers: loading.lines.map((line) => line.containerNumber) })))) {
    throw new OfficeError("This BL is already marked loaded");
  }
  if (!loadingEligible({
    entryStatus: bl.entryStatus,
    officeEntryNumber: bl.officeEntryNumber,
    issued: bl.doRecord?.issued,
    loaded: false,
    gateInDate: bl.gateInDate,
    dischargeDate: bl.dischargeDate,
    containers: bl.containers,
  })) {
    throw new OfficeError("This BL is not ready for loading. It needs a registered entry and an issued D.O.");
  }
  const staff = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true } });
  const who = loadedByChoice(fields, staff);
  const today = nairobiToday();
  const issues = confirmLoadingIssues({ loadedOn: fields.loadedOn, loadedBy: who.name, today });
  if (issues.length) throw new OfficeError(issues[0]);
  const loadedOn = isoDate(fields.loadedOn);
  if (!loadedOn) throw new OfficeError("Loading date is required");
  const picked = recorded.length ? pickedContainers(fields) : [];
  const selectionIssue = containerSelectionIssue(recorded, picked);
  if (selectionIssue) throw new OfficeError(selectionIssue);
  const repeatIssue = alreadyLoadedIssue(picked, loadedNumbers);
  if (repeatIssue) throw new OfficeError(repeatIssue);
  let trucks = trucksFromFields(fields);
  const notes = (fields.notes || "").trim();
  const transportCompany = (fields.transportCompany || "").trim();
  const fleet = await prisma.truck.findMany({ select: { id: true, registration: true } });
  const listed = fleet.map((truck) => ({ id: truck.id, plate: truck.registration }));
  const indexes = recorded.length
    ? picked.map((number) => Object.keys(fields).find((key) => /^container_\d+$/.test(key) && fields[key].trim() === number)?.slice("container_".length)).filter((index): index is string => Boolean(index))
    : Object.keys(fields).filter((key) => /^truck_\d+$/.test(key)).map((key) => key.slice("truck_".length));
  const lines = indexes.map((index) => {
    const mode = fields[`truckMode_${index}`] === "other" ? "other" : "registered";
    const plate = (fields[`truck_${index}`] || "").trim();
    const requested = fields[`truckId_${index}`] || "";
    const ownerName = (fields[`owner_${index}`] || "").trim();
    const ownerPhone = (fields[`phone_${index}`] || "").trim();
    const containerNumber = recorded.length ? (fields[`container_${index}`] || "").trim() : "";
    const issue = truckChoiceIssue({ mode, plate, truckId: requested, owner: ownerName }, listed);
    if (issue) throw new OfficeError(issue);
    if (mode === "other") return { containerNumber, plate: normalizeOtherTruckPlate(plate), truckId: null, ownerName, ownerPhone, source: "OTHER" };
    const truckId = registeredTruckId({ plate, truckId: requested }, listed);
    const savedPlate = fleet.find((truck) => truck.id === truckId)?.registration || plate;
    return { containerNumber, plate: savedPlate, truckId, ownerName: "", ownerPhone: "", source: "REGISTERED" };
  });
  if (lines.length) trucks = lines.map((line) => [line.containerNumber, line.plate].filter(Boolean).join(" ")).join("; ");
  if (!recorded.length && !lines.length && trucks) {
    const truckId = matchListedTruck(trucks, listed);
    lines.push({ containerNumber: "", plate: trucks, truckId, ownerName: "", ownerPhone: "", source: truckId ? "REGISTERED" : "" });
  }
  const saved = await prisma.fieldLoading.create({
    data: {
      blId: bl.id,
      loadedOn: noon(loadedOn),
      loadedByName: who.name,
      loadedById: who.userId,
      trucks,
      notes,
      transportCompany,
      confirmedById: actor.id,
      lines: lines.length ? { create: lines } : undefined,
    },
  });
  for (const line of lines) {
    if (line.source !== "OTHER" || !line.plate) continue;
    const owner = [line.ownerName, line.ownerPhone].filter(Boolean).join(", ");
    await prisma.officeAlert.create({
      data: {
        module: "TRANSPORT",
        kind: "NEW_TRUCK",
        blId: bl.id,
        status: "OPEN",
        message: `New truck ${line.plate} (owner ${owner}) used on BL ${bl.blNumber} – please register the truck/owner`,
      },
    });
  }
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
    summary: `Field loading confirmed for ${bl.blNumber} on ${loadedOn} by ${who.name}${lines.length ? `. ${lines.map((line) => truckRecordText(line)).filter(Boolean).join(", ")}` : ""}`,
    after: { loadedOn, loadedByName: who.name, trucks, notes },
  });
  const packs = [
    ...bl.fieldLoadings.map((loading) => ({ legacy: loading.lines.length === 0, containers: loading.lines.map((line) => line.containerNumber) })),
    { legacy: false, containers: lines.map((line) => line.containerNumber) },
  ];
  return { complete: loadCovered(recorded, packs) };
}

export async function undoFieldLoading(actor: Principal, fields: Record<string, string>) {
  if (!canUndoFieldLoading(actor)) throw new OfficeError("Only an Admin or Super Admin can undo a loading confirmation.", 403);
  const reasonIssue = undoLoadingIssue(fields.reason);
  if (reasonIssue) throw new OfficeError(reasonIssue);
  const reason = fields.reason.trim();
  const rows = await prisma.fieldLoading.findMany({
    where: { blId: fields.blId || "" },
    include: { bl: { select: { id: true, blNumber: true } }, confirmedBy: { select: { name: true } } },
    orderBy: { confirmedAt: "desc" },
  });
  const row = rows[0];
  if (!row) throw new OfficeError("This BL is not marked loaded", 404);
  await prisma.fieldLoading.deleteMany({ where: { blId: row.blId } });
  await prisma.officeAlert.updateMany({
    where: { blId: row.blId, kind: "NEW_TRUCK", status: "OPEN" },
    data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: actor.id },
  });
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
