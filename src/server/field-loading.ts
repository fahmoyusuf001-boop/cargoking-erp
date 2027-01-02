import { cache } from "react";
import { specialCargoLabel } from "@/lib/transport-rates";
import type { Principal } from "@/lib/permissions";
import { canConfirmFieldLoading, canDecideGateTruckChange, canEditFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { clockTime, isoDate, nairobiToday } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { alreadyLoadedIssue, confirmLoadingIssues, containerKey, containerSelectionIssue, containerSummary, containerWeightLabel, daysSinceDo, deliveredCovered, displayBlNumber, driverPhoneDisplay, fieldClearancePlace, fieldClientName, fieldConsigneeName, fieldDriverPhone, fieldLoadPack, fieldShippingLine, followUpIssues, gatePassConsigneeLabel, gatePassFileName, gatePassLocationLabel, gatePassReference, loadedByChoice, loadingEligible, loadingLate, matchListedTruck, missingPiece, normalizeOtherTruckPlate, openContainerNumbers, pickedContainers, plannedCovered, plateKey, queueBucket, registeredTruckId, truckChoiceIssue, truckRecordText, trucksFromFields, undoLoadingIssue, waitingSince } from "@/lib/field-loading";
import { lookupGatePassWeightKg } from "@/lib/gate-pass-weight";
import { looksLikeFieldCode, type FieldSearchRecord } from "@/lib/field-loading-search";
import { compactCode } from "@/lib/module-search";
import { canonicalOwnerCompanyName, ownerKey, storeOwnerName, truckOwnerName } from "@/lib/transport";
import { canonicalOwnerKey, conflictingOwnerMessage, fieldOwnerConflictIssue, findTruckByPlate, truckOwnerFieldsIssue } from "@/lib/truck-registry";
import { registeredTruckIdentity } from "@/lib/truck-owner-lock";
import { containerSummary as containerSizeBadge, destinationLabel } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";
import { assertReservedContainerTruck } from "@/server/own-fleet-reserve-truck";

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
  containerReservations: Record<string, string>;
  specialTags: Record<string, string>;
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
  truckLines: { plate: string; ownerName: string; source: string; truckId: string | null; driverPhone: string }[];
  editLines: FieldLoadingEditLine[];
  notes: string;
  transportCompany: string;
  confirmedByName: string;
  confirmedAt: Date | null;
  portDate: string | null;
  portEstimated: boolean;
  locationKey: string;
  location: string;
  gatePassId: string;
  gatePassReference: string;
  gatePassFileName: string;
};

const include = {
  client: { select: { name: true } },
  consignee: { select: { name: true } },
  shippingLine: { select: { name: true } },
  containers: { select: { number: true, size: true, containerType: true, transportType: true, dg: true, weightKg: true, gatedInDate: true, gateEstimated: true, dischargeDate: true, dischargeEstimated: true, ownFleetReservation: { select: { reservedBy: { select: { name: true } } } } }, orderBy: { number: "asc" as const } },
  doRecord: { select: { issued: true, issuedAt: true } },
  fieldLoadings: { include: { confirmedBy: { select: { name: true } }, gatePass: { select: { id: true, reference: true } }, lines: { include: { truck: { select: { id: true, registration: true, driver: { select: { phone: true } } } } } } }, orderBy: { confirmedAt: "desc" as const } },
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
  containers: { number: string; size?: string | null; containerType?: string | null; transportType?: string | null; dg?: boolean | null; weightKg?: { toString(): string } | number | null; gatedInDate: Date | null; gateEstimated?: boolean; dischargeDate: Date | null; dischargeEstimated?: boolean; ownFleetReservation?: { reservedBy: { name: string } } | null }[];
  doRecord: { issued: boolean; issuedAt: Date | null } | null;
  doFollowUps: FieldFollowUp[];
  fieldLoadings: { id: string; loadedOn: Date; loadedByName: string; trucks: string; notes: string; transportCompany: string; confirmedAt: Date; gateOutAt?: Date | null; gatePass?: { id: string; reference: string } | null; confirmedBy: { name: string }; lines: { id: string; containerNumber: string; plate: string; ownerName?: string | null; ownerPhone?: string | null; source?: string | null; truckId?: string | null; gateOutAt?: Date | null; truck?: { driver?: { phone: string | null } | null } | null }[] }[];
}, today: string): FieldQueueRow {
  const numbers = bl.containers.map((container) => container.number);
  const weightOf = (number: string) => bl.containers.find((container) => container.number === number)?.weightKg;
  const loadings = bl.fieldLoadings;
  const packs = loadings.map((loading) => fieldLoadPack(loading));
  const covered = deliveredCovered(numbers, packs);
  const openNumbers = covered || !numbers.length ? numbers : openContainerNumbers(numbers, packs);
  const latest = loadings.find((loading) => loading.gateOutAt) || loadings[0];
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
    containerReservations: Object.fromEntries(bl.containers.flatMap((container) => container.ownFleetReservation?.reservedBy.name ? [[container.number, container.ownFleetReservation.reservedBy.name]] : [])),
    specialTags: Object.fromEntries(bl.containers.flatMap((container) => {
      const label = specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg });
      return label ? [[container.number, label]] : [];
    })),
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
    late: loadingLate(queueBucket({ ...facts, loaded: plannedCovered(numbers, packs) && covered }) === "awaiting" ? (since ? daysSinceDo(since, today) : null) : days),
    loadedOn: latest ? isoDate(latest.loadedOn) : null,
    loadedByName: [...new Set(loadings.map((loading) => loading.loadedByName).filter(Boolean))].join(", "),
    truckLines: loadings.flatMap((loading) => loading.lines.map((line) => ({
      plate: line.plate,
      ownerName: line.ownerName || "",
      source: line.source || "",
      truckId: line.truckId ?? null,
      driverPhone: fieldDriverPhone(line.ownerPhone, line.truck?.driver?.phone),
    })).filter((line) => line.plate)),
    editLines: loadings.flatMap((loading) => (loading.lines.length ? loading.lines : [{ id: loading.id, containerNumber: "", plate: loading.trucks, ownerName: "", ownerPhone: "", source: "", truckId: null, truck: null }]).map((line) => ({
      loadingId: loading.id,
      lineId: line.id,
      gatePassId: loading.gatePass?.id || "",
      container: line.containerNumber,
      plate: line.plate,
      ownerName: line.ownerName || "",
      ownerPhone: line.ownerPhone || "",
      driverPhone: fieldDriverPhone(line.ownerPhone, line.truck?.driver?.phone),
      source: line.source || "",
      truckId: line.truckId ?? null,
      loadedOn: isoDate(loading.loadedOn) || "",
      loadedByName: loading.loadedByName,
      transportCompany: loading.transportCompany,
      notes: loading.notes,
      passNotes: "",
      pendingTruckChange: false,
    }))),
    trucks: loadings.flatMap((loading) => loading.lines.map((line) => truckRecordText(line)).filter(Boolean)).join(", ") || loadings.map((loading) => loading.trucks).filter(Boolean).join("; "),
    notes: loadings.map((loading) => loading.notes).filter(Boolean).join(" · "),
    transportCompany: [...new Set(loadings.map((loading) => loading.transportCompany).filter(Boolean))].join(", "),
    confirmedByName: latest?.confirmedBy.name || "",
    confirmedAt: latest?.confirmedAt ?? null,
    locationKey: place.key,
    location: place.label,
    gatePassId: loadings.find((loading) => loading.gatePass?.id)?.gatePass?.id || "",
    gatePassReference: loadings.find((loading) => loading.gatePass?.reference)?.gatePass?.reference || "",
    gatePassFileName: "",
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
    select: { id: true, blNumber: true, containers: { select: { number: true } }, fieldLoadings: { select: { gateOutAt: true, lines: { select: { containerNumber: true, gateOutAt: true } } } } },
  });
  const pending = rows.filter((row) => {
    const packs = row.fieldLoadings.map((loading) => fieldLoadPack(loading));
    const numbers = row.containers.map((container) => container.number);
    return numbers.length ? openContainerNumbers(numbers, packs).length > 0 : !plannedCovered(numbers, packs);
  });
  void ensureFieldAlerts(pending).catch((error) => {
    console.warn("Field loading alert failed.", error instanceof Error ? error.message : error);
  });
  return pending.length;
});

/**
 * One BL/container lookup for Field Loading search. Space and case are ignored.
 * Prisma loads the matching files and their loading lines in a single include, not per row.
 */
export async function lookupFieldLoadingFiles(query: string): Promise<FieldSearchRecord[]> {
  if (!looksLikeFieldCode(query)) return [];
  const needle = compactCode(query);
  const like = `%${needle}%`;
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM (
      SELECT id FROM "BillOfLading"
      WHERE replace(upper("blNumber"), ' ', '') LIKE ${like}
      UNION
      SELECT "blId" AS id FROM "Container"
      WHERE replace(upper(number), ' ', '') LIKE ${like}
    ) hits
    LIMIT 20
  `;
  if (!ids.length) return [];
  const rows = await prisma.billOfLading.findMany({
    where: { id: { in: ids.map((row) => row.id) } },
    select: {
      id: true,
      blNumber: true,
      officeClient: true,
      officeClientOther: true,
      entryStatus: true,
      officeEntryNumber: true,
      entryStation: true,
      clearanceStation: true,
      clearanceStationOther: true,
      cfsOrPort: true,
      gateInDate: true,
      dischargeDate: true,
      client: { select: { name: true } },
      consignee: { select: { name: true } },
      containers: { select: { number: true, gatedInDate: true, dischargeDate: true } },
      doRecord: { select: { issued: true } },
      fieldLoadings: { select: { gateOutAt: true, lines: { select: { containerNumber: true, gateOutAt: true } } } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    blNumber: row.blNumber,
    officeClient: row.officeClient,
    officeClientOther: row.officeClientOther,
    clientName: row.client.name,
    consigneeName: row.consignee.name,
    entryStatus: row.entryStatus,
    officeEntryNumber: row.officeEntryNumber,
    entryStation: row.entryStation,
    clearanceStation: row.clearanceStation,
    clearanceStationOther: row.clearanceStationOther,
    cfsOrPort: row.cfsOrPort,
    gateInDate: row.gateInDate,
    dischargeDate: row.dischargeDate,
    issued: row.doRecord?.issued ?? false,
    containers: row.containers,
    fieldLoadings: row.fieldLoadings,
  }));
}

export const listFieldLoading = cache(async (): Promise<{ awaiting: FieldQueueRow[]; pending: FieldQueueRow[]; gateOut: FieldGatePassView[]; gateDone: FieldGatePassView[]; delivered: FieldQueueRow[] }> => {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({ where: queueWhere, include });
  const awaiting: FieldQueueRow[] = [];
  const pending: FieldQueueRow[] = [];
  const delivered: FieldQueueRow[] = [];
  for (const row of rows) {
    const numbers = row.containers.map((container) => container.number);
    const packs = row.fieldLoadings.map((loading) => fieldLoadPack(loading));
    const eligible = queueBucket({
      entryStatus: row.entryStatus,
      officeEntryNumber: row.officeEntryNumber,
      issued: row.doRecord?.issued,
      gateInDate: row.gateInDate,
      dischargeDate: row.dischargeDate,
      containers: row.containers,
      loaded: false,
    });
    if (eligible === "out") continue;
    const mapped = toRow(row, today);
    if (eligible === "awaiting") {
      awaiting.push(mapped);
      continue;
    }
    if (deliveredCovered(numbers, packs)) delivered.push(mapped);
    else if (numbers.length ? openContainerNumbers(numbers, packs).length > 0 : !plannedCovered(numbers, packs)) pending.push(mapped);
  }
  const passes = await listGatePasses();
  const gateOut = passes.filter((pass) => pass.waiting > 0);
  const gateDone = passes.filter((pass) => pass.waiting === 0);
  awaiting.sort((a, b) => (a.waitingSince || "9999").localeCompare(b.waitingSince || "9999"));
  pending.sort((a, b) => (a.doDate || "9999").localeCompare(b.doDate || "9999"));
  delivered.sort((a, b) => (b.confirmedAt?.getTime() || 0) - (a.confirmedAt?.getTime() || 0));
  const deliveredPhones = await driverPhonesByPlate(delivered.flatMap((row) => [...row.truckLines, ...row.editLines].filter((line) => line.driverPhone === "—").map((line) => line.plate)));
  for (const row of delivered) {
    row.truckLines = row.truckLines.map((line) => ({ ...line, driverPhone: phoneForPlate(line.driverPhone, line.plate, deliveredPhones) }));
    row.editLines = row.editLines.map((line) => ({ ...line, driverPhone: phoneForPlate(line.driverPhone, line.plate, deliveredPhones) }));
    row.gatePassFileName = passes.find((pass) => pass.id === row.gatePassId)?.fileName || gatePassFileName(row.gatePassReference);
  }
  void ensureFieldAlerts(pending.map((row) => ({ id: row.id, blNumber: row.blNumber }))).catch((error) => {
    console.warn("Field loading alert failed.", error instanceof Error ? error.message : error);
  });
  return { awaiting, pending, gateOut, gateDone, delivered };
});

export type FieldGatePassLine = {
  loadingId: string;
  lineId: string;
  blId: string;
  blNumber: string;
  entryNumber: string;
  client: string;
  consignee: string;
  destination: string;
  container: string;
  specialTag?: string | null;
  reservedByName: string;
  truck: string;
  driverPhone: string;
  ownerName: string;
  ownerPhone: string;
  source: string;
  truckId: string | null;
  loadedOn: string;
  loadedByName: string;
  transportCompany: string;
  passNotes: string;
  notes: string;
  gatedOut: boolean;
  pendingTruckChange: { id: string; currentPlate: string; requestedPlate: string; reason: string; requestedByName: string } | null;
};

export type FieldLoadingEditLine = {
  loadingId: string;
  lineId: string;
  gatePassId: string;
  container: string;
  plate: string;
  ownerName: string;
  ownerPhone: string;
  driverPhone: string;
  source: string;
  truckId: string | null;
  loadedOn: string;
  loadedByName: string;
  transportCompany: string;
  notes: string;
  passNotes: string;
  pendingTruckChange: boolean;
};

export type FieldGatePassView = {
  id: string;
  reference: string;
  locationKey: string;
  location: string;
  notes: string;
  preparedAt: Date;
  preparedByName: string;
  lines: FieldGatePassLine[];
  waiting: number;
  fileName: string;
};

async function driverPhonesByPlate(plates: string[]): Promise<Map<string, string>> {
  const keys = [...new Set(plates.map(plateKey).filter(Boolean))];
  if (!keys.length) return new Map();
  const trucks = await prisma.truck.findMany({
    where: { driverId: { not: null } },
    select: { registration: true, driver: { select: { phone: true } } },
  });
  const phones = new Map<string, string>();
  for (const truck of trucks) {
    const key = plateKey(truck.registration);
    if (keys.includes(key)) phones.set(key, driverPhoneDisplay(truck.driver?.phone));
  }
  return phones;
}

function phoneForPlate(current: string, plate: string, phones: Map<string, string>): string {
  if (current && current !== "—") return current;
  return phones.get(plateKey(plate)) || "—";
}

async function listGatePasses(): Promise<FieldGatePassView[]> {
  const passes = await prisma.fieldGatePass.findMany({
    include: {
      preparedBy: { select: { name: true } },
      loadings: {
        include: {
          lines: { include: { truck: { select: { driver: { select: { phone: true } } } } } },
          bl: { select: { id: true, blNumber: true, officeEntryNumber: true, officeClient: true, officeClientOther: true, finalDestinationTown: true, client: { select: { name: true } }, consignee: { select: { name: true } }, containers: { select: { number: true, transportType: true, containerType: true, dg: true, ownFleetReservation: { select: { reservedBy: { select: { name: true } } } } } } } },
        },
      },
    },
    orderBy: { preparedAt: "desc" },
  });
  const pending = await prisma.fieldGateTruckChange.findMany({
    where: { status: "PENDING", gatePassId: { in: passes.map((pass) => pass.id) } },
    include: { requestedBy: { select: { name: true } } },
  });
  const mapped = passes.map((pass) => {
    const lines = pass.loadings.flatMap((loading) => {
      const rows = loading.lines.length ? loading.lines : [{ id: loading.id, containerNumber: "", plate: loading.trucks, gateOutAt: loading.gateOutAt, truck: null, ownerName: "", ownerPhone: "", source: "", truckId: null }];
      return rows.map((line) => {
        const change = pending.find((item) => item.lineId === line.id || (!item.lineId && item.loadingId === loading.id));
        return {
          loadingId: loading.id,
          lineId: line.id,
          blId: loading.bl.id,
          blNumber: displayBlNumber(loading.bl.blNumber),
          entryNumber: (loading.bl.officeEntryNumber || "").trim(),
          client: fieldClientName({ officeClient: loading.bl.officeClient, officeClientOther: loading.bl.officeClientOther, clientName: loading.bl.client.name }),
          consignee: gatePassConsigneeLabel(loading.bl.consignee.name, loading.bl.blNumber),
          destination: destinationLabel(loading.bl.finalDestinationTown),
          container: line.containerNumber,
          specialTag: (() => {
            const box = loading.bl.containers.find((container) => container.number.replace(/\s+/g, "").toUpperCase() === (line.containerNumber || "").replace(/\s+/g, "").toUpperCase());
            return box ? specialCargoLabel({ transportType: box.transportType, containerType: box.containerType, dg: box.dg }) : null;
          })(),
          reservedByName: loading.bl.containers.find((container) => container.number.replace(/\s+/g, "").toUpperCase() === (line.containerNumber || "").replace(/\s+/g, "").toUpperCase())?.ownFleetReservation?.reservedBy.name || "",
          truck: line.plate,
          driverPhone: fieldDriverPhone("ownerPhone" in line ? line.ownerPhone : "", line.truck?.driver?.phone),
          ownerName: ("ownerName" in line ? line.ownerName : "") || "",
          ownerPhone: ("ownerPhone" in line ? line.ownerPhone : "") || "",
          source: ("source" in line ? line.source : "") || "",
          truckId: ("truckId" in line ? line.truckId : null) ?? null,
          loadedOn: isoDate(loading.loadedOn) || "",
          loadedByName: loading.loadedByName,
          transportCompany: loading.transportCompany,
          passNotes: pass.notes,
          notes: loading.notes,
          gatedOut: Boolean(line.gateOutAt || loading.gateOutAt),
          pendingTruckChange: change ? { id: change.id, currentPlate: change.currentPlate, requestedPlate: change.requestedPlate, reason: change.reason, requestedByName: change.requestedBy.name } : null,
        };
      });
    }).sort((left, right) => Number(left.gatedOut) - Number(right.gatedOut) || left.blNumber.localeCompare(right.blNumber) || left.container.localeCompare(right.container));
    return {
      id: pass.id,
      reference: pass.reference,
      locationKey: pass.locationKey,
      location: pass.location,
      notes: pass.notes,
      preparedAt: pass.preparedAt,
      preparedByName: pass.preparedBy.name,
      lines,
      waiting: lines.filter((line) => !line.gatedOut).length,
      fileName: gatePassFileName(pass.reference, lines),
    };
  });
  const phones = await driverPhonesByPlate(mapped.flatMap((pass) => pass.lines.filter((line) => line.driverPhone === "—").map((line) => line.truck)));
  return mapped.map((pass) => {
    const lines = pass.lines.map((line) => ({ ...line, driverPhone: phoneForPlate(line.driverPhone, line.truck, phones) }));
    return { ...pass, lines, fileName: gatePassFileName(pass.reference, lines) };
  });
}

export async function gatePassDocument(id: string) {
  const pass = await prisma.fieldGatePass.findUnique({
    where: { id },
    include: {
      preparedBy: { select: { name: true } },
      loadings: {
        include: {
          lines: { include: { truck: { select: { driver: { select: { phone: true } } } } } },
          bl: { select: { blNumber: true, officeEntryNumber: true, finalDestinationTown: true, cargoType: true, looseWeightKg: true, consignee: { select: { name: true } }, containers: { select: { number: true, weightKg: true } }, looseLines: { select: { weightKg: true } } } },
        },
      },
    },
  });
  if (!pass) return null;
  const lines = pass.loadings.flatMap((loading) => {
    const rows = loading.lines.length ? loading.lines : [{ containerNumber: "", plate: loading.trucks, truck: null }];
    return rows.map((line) => ({
      blNumber: displayBlNumber(loading.bl.blNumber),
      entryNumber: (loading.bl.officeEntryNumber || "").trim(),
      container: line.containerNumber,
      weightKg: lookupGatePassWeightKg({
        containerNumber: line.containerNumber,
        containers: loading.bl.containers,
        cargoType: loading.bl.cargoType,
        looseWeightKg: loading.bl.looseWeightKg,
        looseLines: loading.bl.looseLines,
      }),
      consignee: gatePassConsigneeLabel(loading.bl.consignee.name, loading.bl.blNumber),
      destination: destinationLabel(loading.bl.finalDestinationTown),
      truck: line.plate,
      driverPhone: fieldDriverPhone("ownerPhone" in line ? line.ownerPhone : "", line.truck?.driver?.phone),
      notes: "",
    }));
  }).sort((left, right) => left.blNumber.localeCompare(right.blNumber) || left.container.localeCompare(right.container));
  const phones = await driverPhonesByPlate(lines.filter((line) => line.driverPhone === "—").map((line) => line.truck));
  return {
    id: pass.id,
    reference: pass.reference,
    location: pass.location,
    preparedAt: pass.preparedAt,
    preparedBy: pass.preparedBy.name,
    notes: pass.notes,
    lines: lines.map((line) => ({ ...line, driverPhone: phoneForPlate(line.driverPhone, line.truck, phones) })),
    fileName: gatePassFileName(pass.reference, lines.map((line) => ({ ...line, driverPhone: phoneForPlate(line.driverPhone, line.truck, phones) }))),
  };
}

export async function fieldTruckChoices() {
  const rows = await prisma.truck.findMany({ select: { id: true, registration: true, status: true, ownerCompany: true, ownerOther: true, transporterName: true, ownerName: true, truckCompany: true }, orderBy: { registration: "asc" } });
  return rows
    .sort((left, right) => Number(right.status === "AVAILABLE") - Number(left.status === "AVAILABLE") || left.registration.localeCompare(right.registration))
    .map((truck) => {
      const identity = registeredTruckIdentity(truck);
      return { id: truck.id, plate: truck.registration, owner: identity.owner, ownerName: truck.ownerName || "", company: identity.company, label: [identity.owner || identity.company, truck.status === "AVAILABLE" ? "Active" : truck.status].filter(Boolean).join(" · ") };
    });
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

type PlanLine = { containerNumber: string; plate: string; truckId: string | null; ownerName: string; ownerPhone: string; source: string };

async function nextGatePassReference(): Promise<string> {
  const day = nairobiToday();
  const prefix = `CGP-${day.replace(/-/g, "")}-`;
  const last = await prisma.fieldGatePass.findFirst({ where: { reference: { startsWith: prefix } }, orderBy: { reference: "desc" }, select: { reference: true } });
  const seq = last ? Number(last.reference.slice(prefix.length)) + 1 : 1;
  return gatePassReference(day, Number.isFinite(seq) && seq > 0 ? seq : 1);
}

function truckLine(fields: Record<string, string>, index: string, containerNumber: string, fleet: { id: string; registration: string }[]): PlanLine {
  const listed = fleet.map((truck) => ({ id: truck.id, plate: truck.registration }));
  const mode = fields[`truckMode_${index}`] === "other" ? "other" : "registered";
  const plate = (fields[`truck_${index}`] || "").trim();
  const requested = fields[`truckId_${index}`] || "";
  const ownerName = canonicalOwnerCompanyName(fields[`owner_${index}`] || "");
  const ownerPhone = (fields[`phone_${index}`] || "").trim();
  const issue = truckChoiceIssue({ mode, plate, truckId: requested, owner: ownerName }, listed);
  if (issue) throw new OfficeError(issue);
  if (mode === "other") return { containerNumber, plate: normalizeOtherTruckPlate(plate), truckId: null, ownerName, ownerPhone, source: "OTHER" };
  const truckId = registeredTruckId({ plate, truckId: requested }, listed);
  const savedPlate = fleet.find((truck) => truck.id === truckId)?.registration || plate;
  return { containerNumber, plate: savedPlate, truckId, ownerName: "", ownerPhone: "", source: "REGISTERED" };
}

async function enforceFieldTruckOwners(lines: PlanLine[], excludeLineId?: string | null, actor?: Principal, confirmSimilar = false, previousOwner = "", skipSimilar = false) {
  const [fleet, fieldLoads] = await Promise.all([
    prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true } }),
    prisma.fieldLoadingTruck.findMany({ select: { id: true, plate: true, ownerName: true } }),
  ]);
  for (const line of lines) {
    if (!line.plate) continue;
    const registered = findTruckByPlate(fleet, line.plate);
    if (registered) {
      const owner = registeredTruckIdentity(registered).owner;
      const knownOwner = owner && canonicalOwnerKey(owner) !== "other" ? owner : "";
      line.truckId = registered.id;
      line.plate = registered.registration;
      if (knownOwner) line.ownerName = knownOwner;
      line.source = "REGISTERED";
      continue;
    }
    if (line.ownerName) {
      const names = truckOwnerFieldsIssue({ ownerName: line.ownerName, ownerCompany: "OTHER", truckCompany: line.ownerName, transporterName: line.ownerName });
      if (names) throw new OfficeError(names);
      if (actor) {
        const { guardSimilarOwnerNames } = await import("@/server/similar-owner-name");
        if (!skipSimilar && (!previousOwner || ownerKey(previousOwner) !== ownerKey(line.ownerName))) {
          await guardSimilarOwnerNames(actor, [line.ownerName], confirmSimilar, previousOwner ? [previousOwner] : []);
        }
      }
    }
    const conflict = fieldOwnerConflictIssue(line.plate, line.ownerName, fieldLoads, excludeLineId);
    if (conflict) throw new OfficeError(conflict);
  }
}

async function planOneBl(actor: Principal, blId: string, fields: Record<string, string>, gatePassId: string, indexes?: string[]) {
  const bl = await prisma.billOfLading.findUnique({
    where: { id: blId },
    include: { doRecord: true, fieldLoadings: { include: { lines: true } }, containers: { select: { number: true, gatedInDate: true, dischargeDate: true } } },
  });
  if (!bl) throw new OfficeError("BL not found", 404);
  const recorded = bl.containers.map((container) => container.number);
  const packs = bl.fieldLoadings.map((loading) => fieldLoadPack(loading));
  const plannedNumbers = bl.fieldLoadings.flatMap((loading) => loading.lines.length ? loading.lines.map((line) => line.containerNumber) : recorded);
  if (deliveredCovered(recorded, packs)) throw new OfficeError("This BL is already marked loaded");
  if (plannedCovered(recorded, packs)) throw new OfficeError("This BL is already on a loading plan");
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
  const picked = recorded.length ? (indexes ? indexes.map((index) => (fields[`container_${index}`] || "").trim()).filter(Boolean) : pickedContainers(fields)) : [];
  const selectionIssue = containerSelectionIssue(recorded, picked);
  if (selectionIssue) throw new OfficeError(selectionIssue);
  const repeatIssue = alreadyLoadedIssue(picked, plannedNumbers);
  if (repeatIssue) throw new OfficeError(repeatIssue.replace("Already loaded", "Already on a loading plan"));
  let trucks = trucksFromFields(fields);
  const notes = (fields.notes || "").trim();
  const transportCompany = canonicalOwnerCompanyName(fields.transportCompany || "");
  const fleet = await prisma.truck.findMany({ select: { id: true, registration: true } });
  const listed = fleet.map((truck) => ({ id: truck.id, plate: truck.registration }));
  const lineIndexes = indexes || (recorded.length
    ? picked.map((number) => Object.keys(fields).find((key) => /^container_\d+$/.test(key) && fields[key].trim() === number)?.slice("container_".length)).filter((index): index is string => Boolean(index))
    : Object.keys(fields).filter((key) => /^truck_\d+$/.test(key)).map((key) => key.slice("truck_".length)));
  const lines = lineIndexes.map((index) => truckLine(fields, index, recorded.length ? (fields[`container_${index}`] || "").trim() : "", fleet));
  if (lines.length) trucks = lines.map((line) => [line.containerNumber, line.plate].filter(Boolean).join(" ")).join("; ");
  if (!recorded.length && !lines.length) {
    const truckId = trucks ? matchListedTruck(trucks, listed) : null;
    lines.push({ containerNumber: "", plate: trucks, truckId, ownerName: "", ownerPhone: "", source: truckId ? "REGISTERED" : "" });
  }
  await enforceFieldTruckOwners(lines, null, actor, fields.confirmSimilar === "1");
  for (const line of lines) {
    await assertReservedContainerTruck({ blId: bl.id, containerNumber: line.containerNumber, truckId: line.truckId, otherTruck: line.source === "OTHER" || !line.truckId });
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
      gatePassId,
      gateOutAt: null,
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
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "FieldLoading",
    entityId: saved.id,
    blId: bl.id,
    module: "TRANSPORT",
    summary: `Loading plan saved for ${bl.blNumber} on ${loadedOn} by ${who.name}${lines.length ? `. ${lines.map((line) => truckRecordText(line)).filter(Boolean).join(", ")}` : ""}. Waiting for Gate Out.`,
    after: { loadedOn, loadedByName: who.name, trucks, notes, gatePassId },
  });
  return bl;
}

/** Saving a plan does not mark the file delivered. Gate Out does that later. */
export async function confirmFieldLoading(actor: Principal, fields: Record<string, string>): Promise<{ complete: boolean; gatePassId: string; reference: string }> {
  return saveLoadingPlan(actor, fields);
}

export async function saveLoadingPlan(actor: Principal, fields: Record<string, string>): Promise<{ complete: boolean; gatePassId: string; reference: string }> {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Preparing a loading plan needs Delivery Order access, or Admin or Super Admin.", 403);
  const picks = Object.keys(fields)
    .filter((key) => /^pick_\d+$/.test(key))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))
    .map((key) => ({ index: key.slice(5), value: fields[key] || "" }))
    .filter((pick) => fields[`load_${pick.index}`] === "yes");
  const groups = new Map<string, string[]>();
  if (picks.length) {
    for (const pick of picks) {
      const [blId, container] = pick.value.split("|");
      if (!blId) continue;
      const list = groups.get(blId) || [];
      list.push(pick.index);
      groups.set(blId, list);
      fields[`container_${pick.index}`] = container || "";
      fields[`load_${pick.index}`] = "yes";
    }
  } else if (fields.blId) {
    groups.set(fields.blId, []);
  }
  if (!groups.size) throw new OfficeError("Select at least one container or BL for the loading plan");
  const places = [];
  for (const blId of groups.keys()) {
    const bl = await prisma.billOfLading.findUnique({
      where: { id: blId },
      select: { id: true, entryStatus: true, officeEntryNumber: true, entryStation: true, clearanceStation: true, clearanceStationOther: true, cfsOrPort: true },
    });
    if (!bl) throw new OfficeError("BL not found", 404);
    places.push(fieldClearancePlace(bl));
  }
  const locationKeys = new Set(places.map((place) => place.key));
  if (locationKeys.size > 1) throw new OfficeError("A loading plan can only include files at the same location");
  const place = places[0];
  const reference = await nextGatePassReference();
  const pass = await prisma.fieldGatePass.create({
    data: {
      reference,
      locationKey: place.key,
      location: gatePassLocationLabel(place),
      notes: (fields.notes || "").trim(),
      preparedById: actor.id,
    },
  });
  try {
    for (const [blId, indexes] of groups) {
      await planOneBl(actor, blId, fields, pass.id, indexes.length ? indexes : undefined);
    }
  } catch (error) {
    await prisma.fieldLoading.deleteMany({ where: { gatePassId: pass.id } });
    try {
      await prisma.fieldGatePass.delete({ where: { id: pass.id } });
    } catch {
      /* the pass may already be gone */
    }
    throw error;
  }
  return { complete: false, gatePassId: pass.id, reference };
}

export async function confirmGateOut(actor: Principal, fields: Record<string, string>): Promise<{ delivered: boolean }> {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Confirming Gate Out needs Delivery Order access, or Admin or Super Admin.", 403);
  const pass = await prisma.fieldGatePass.findUnique({
    where: { id: fields.gatePassId || "" },
    include: { loadings: { include: { lines: true, bl: { select: { id: true, blNumber: true, containers: { select: { number: true } }, fieldLoadings: { include: { lines: true } } } } } } },
  });
  if (!pass) throw new OfficeError("That gate pass was not found", 404);
  const now = new Date();
  const lineId = (fields.lineId || "").trim();
  const targets = pass.loadings.flatMap((loading) => loading.lines.map((line) => ({ loading, line })));
  const chosen = lineId ? targets.filter((item) => item.line.id === lineId) : targets.filter((item) => !item.line.gateOutAt && !item.loading.gateOutAt);
  const bare = lineId ? [] : pass.loadings.filter((loading) => !loading.lines.length && !loading.gateOutAt);
  if (!chosen.length && !bare.length) throw new OfficeError(lineId ? "That container is not on this gate pass" : "Every container on this gate pass is already out");
  const pendingChange = await prisma.fieldGateTruckChange.findFirst({
    where: {
      status: "PENDING",
      gatePassId: pass.id,
      OR: [
        { lineId: { in: chosen.map((item) => item.line.id) } },
        { loadingId: { in: [...chosen.map((item) => item.loading.id), ...bare.map((loading) => loading.id)] }, lineId: null },
      ],
    },
  });
  if (pendingChange) throw new OfficeError("A truck change is waiting for Admin. The container stays in Awaiting Gate Out with the original truck until that request is approved or rejected.");
  for (const item of chosen) {
    if (item.line.gateOutAt) continue;
    await prisma.fieldLoadingTruck.update({ where: { id: item.line.id }, data: { gateOutAt: now, gateOutById: actor.id } });
  }
  const loadingIds = [...new Set([...chosen.map((item) => item.loading.id), ...bare.map((loading) => loading.id)])];
  for (const loadingId of loadingIds) {
    const loading = await prisma.fieldLoading.findUnique({ where: { id: loadingId }, include: { lines: true, bl: { select: { id: true, blNumber: true, containers: { select: { number: true } }, fieldLoadings: { include: { lines: true } } } } } });
    if (!loading) continue;
    const allOut = loading.lines.length ? loading.lines.every((line) => line.gateOutAt || chosen.some((item) => item.line.id === line.id)) : true;
    if (allOut && !loading.gateOutAt) {
      await prisma.fieldLoading.update({ where: { id: loading.id }, data: { gateOutAt: now, gateOutById: actor.id } });
    }
    const packs = loading.bl.fieldLoadings.map((row) => fieldLoadPack(row.id === loading.id ? { ...row, gateOutAt: allOut ? now : row.gateOutAt, lines: row.lines.map((line) => ({ ...line, gateOutAt: line.gateOutAt || (chosen.some((item) => item.line.id === line.id) ? now : null) })) } : row));
    if (deliveredCovered(loading.bl.containers.map((container) => container.number), packs)) {
      await prisma.officeAlert.updateMany({
        where: { blId: loading.bl.id, kind: "LOADING_READY", status: "OPEN" },
        data: { status: "RESOLVED", resolvedAt: now, resolvedById: actor.id },
      });
    }
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "FieldGatePass",
    entityId: pass.id,
    module: "TRANSPORT",
    summary: lineId ? `Gate Out confirmed for one container on ${pass.reference}` : `Gate Out confirmed for ${pass.reference}`,
  });
  const refreshed = await prisma.fieldGatePass.findUnique({ where: { id: pass.id }, include: { loadings: { include: { lines: true } } } });
  const waiting = refreshed?.loadings.some((loading) => loading.lines.some((line) => !line.gateOutAt) || (!loading.lines.length && !loading.gateOutAt));
  return { delivered: !waiting };
}

async function refreshLoadingTrucks(loadingId: string) {
  const loading = await prisma.fieldLoading.findUnique({ where: { id: loadingId }, include: { lines: true } });
  if (!loading) return;
  const trucks = loading.lines.map((line) => [line.containerNumber, line.plate].filter(Boolean).join(" ")).filter(Boolean).join("; ") || loading.trucks;
  await prisma.fieldLoading.update({ where: { id: loadingId }, data: { trucks } });
}

export async function requestGateTruckChange(actor: Principal, fields: Record<string, string>) {
  if (!canConfirmFieldLoading(actor)) throw new OfficeError("You can look at Field Loading. Requesting a truck change needs Delivery Order access, or Admin or Super Admin.", 403);
  const pass = await prisma.fieldGatePass.findUnique({
    where: { id: fields.gatePassId || "" },
    include: { loadings: { include: { lines: true, bl: { select: { id: true, blNumber: true } } } } },
  });
  if (!pass) throw new OfficeError("That gate pass was not found", 404);
  const lineId = (fields.lineId || "").trim();
  if (!lineId) throw new OfficeError("Choose the container whose truck should change");
  const loading = pass.loadings.find((item) => item.lines.some((line) => line.id === lineId) || (!item.lines.length && item.id === lineId));
  if (!loading) throw new OfficeError("That container is not on this gate pass", 404);
  const line = loading.lines.find((item) => item.id === lineId);
  if (line?.gateOutAt || (!line && loading.gateOutAt)) throw new OfficeError("This container is already gated out");
  const open = await prisma.fieldGateTruckChange.findFirst({ where: { status: "PENDING", OR: [{ lineId }, { loadingId: loading.id, lineId: null }] } });
  if (open) throw new OfficeError("A truck change is already waiting for Admin on this container");
  const fleet = await prisma.truck.findMany({ select: { id: true, registration: true } });
  const next = truckLine(fields, "0", line?.containerNumber || "", fleet);
  if (!next.plate) throw new OfficeError("Choose a replacement truck");
  await enforceFieldTruckOwners([next], line?.id, actor, fields.confirmSimilar === "1");
  await assertReservedContainerTruck({ blId: loading.blId, containerNumber: line?.containerNumber || "", truckId: next.truckId, otherTruck: next.source === "OTHER" || !next.truckId });
  const currentPlate = line?.plate || loading.trucks;
  if (plateKey(next.plate) === plateKey(currentPlate) && (next.truckId || null) === (line?.truckId || null)) {
    throw new OfficeError("Choose a different truck from the one already on this container");
  }
  const saved = await prisma.fieldGateTruckChange.create({
    data: {
      gatePassId: pass.id,
      loadingId: loading.id,
      lineId: line?.id || null,
      currentPlate,
      requestedPlate: next.plate,
      requestedTruckId: next.truckId,
      requestedOwnerName: next.ownerName,
      requestedOwnerPhone: next.ownerPhone,
      requestedSource: next.source,
      reason: (fields.reason || "").trim(),
      requestedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "FieldGateTruckChange",
    entityId: saved.id,
    blId: loading.blId,
    module: "TRANSPORT",
    summary: `Truck change requested on ${pass.reference}: ${currentPlate || "—"} to ${next.plate}. The current truck stays until Admin approves.`,
    after: { currentPlate, requestedPlate: next.plate, reason: saved.reason },
  });
  await prisma.officeAlert.create({
    data: {
      module: "FIELD",
      kind: "TRUCK_CHANGE",
      blId: loading.blId,
      status: "OPEN",
      message: `Truck change ${saved.id} waiting for Admin on ${pass.reference}: ${line?.containerNumber || "Loose cargo"} ${currentPlate || "—"} to ${next.plate}. The container stays in Awaiting Gate Out with the original truck until approved.`,
    },
  });
  return saved;
}

async function resolveTruckChangeAlert(requestId: string, actorId: string) {
  await prisma.officeAlert.updateMany({
    where: { kind: "TRUCK_CHANGE", status: "OPEN", message: { contains: requestId } },
    data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: actorId },
  });
}

export async function countPendingGateTruckChanges(): Promise<number> {
  return prisma.fieldGateTruckChange.count({ where: { status: "PENDING" } });
}

export async function listPendingGateTruckChanges() {
  return prisma.fieldGateTruckChange.findMany({
    where: { status: "PENDING" },
    include: { requestedBy: { select: { name: true } } },
    orderBy: { requestedAt: "asc" },
  });
}

export async function decideGateTruckChange(actor: Principal, fields: Record<string, string>) {
  if (!canDecideGateTruckChange(actor)) throw new OfficeError("Only an Admin or Super Admin can approve or reject a truck change.", 403);
  const decision = fields.decision === "REJECT" ? "REJECT" : fields.decision === "APPROVE" ? "APPROVE" : "";
  if (!decision) throw new OfficeError("Choose Approve or Reject");
  const request = await prisma.fieldGateTruckChange.findUnique({
    where: { id: fields.requestId || "" },
    include: { line: true, requestedBy: { select: { name: true } } },
  });
  if (!request || request.status !== "PENDING") throw new OfficeError("That truck change is no longer waiting", 404);
  const note = (fields.decisionNote || fields.reason || "").trim();
  if (decision === "REJECT") {
    await prisma.fieldGateTruckChange.update({
      where: { id: request.id },
      data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
    });
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "FieldGateTruckChange",
      entityId: request.id,
      module: "TRANSPORT",
      summary: `Truck change rejected on gate pass. ${request.currentPlate || "—"} stays. Requested ${request.requestedPlate}.${note ? ` ${note}` : ""}`,
      before: { plate: request.currentPlate },
      after: { plate: request.currentPlate, status: "REJECTED" },
    });
    await resolveTruckChangeAlert(request.id, actor.id);
    return;
  }
  const claimed = await prisma.fieldGateTruckChange.updateMany({
    where: { id: request.id, status: "PENDING" },
    data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
  });
  if (claimed.count !== 1) throw new OfficeError("That truck change is no longer waiting");
  if (request.lineId) {
    const nextLine = {
      containerNumber: "",
      plate: request.requestedPlate,
      truckId: request.requestedTruckId,
      ownerName: request.requestedOwnerName,
      ownerPhone: request.requestedOwnerPhone,
      source: request.requestedSource,
    };
    await enforceFieldTruckOwners([nextLine], request.lineId, actor, true, request.requestedOwnerName, true);
    const reservedLoading = await prisma.fieldLoading.findUnique({ where: { id: request.loadingId }, select: { blId: true } });
    await assertReservedContainerTruck({ blId: reservedLoading?.blId, containerNumber: request.line?.containerNumber || "", truckId: nextLine.truckId, otherTruck: nextLine.source === "OTHER" || !nextLine.truckId });
    await prisma.fieldLoadingTruck.update({
      where: { id: request.lineId },
      data: {
        plate: nextLine.plate,
        truckId: nextLine.truckId,
        ownerName: nextLine.ownerName,
        ownerPhone: nextLine.ownerPhone,
        source: nextLine.source,
      },
    });
  } else {
    await prisma.fieldLoading.update({ where: { id: request.loadingId }, data: { trucks: request.requestedPlate } });
  }
  await refreshLoadingTrucks(request.loadingId);
  if (request.requestedSource === "OTHER" && request.requestedPlate) {
    const loading = await prisma.fieldLoading.findUnique({ where: { id: request.loadingId }, include: { bl: { select: { blNumber: true } } } });
    if (loading) {
      const owner = [request.requestedOwnerName, request.requestedOwnerPhone].filter(Boolean).join(", ");
      await prisma.officeAlert.create({
        data: {
          module: "TRANSPORT",
          kind: "NEW_TRUCK",
          blId: loading.blId,
          status: "OPEN",
          message: `New truck ${request.requestedPlate} (owner ${owner}) used on BL ${loading.bl.blNumber} – please register the truck/owner`,
        },
      });
    }
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "FieldGateTruckChange",
    entityId: request.id,
    module: "TRANSPORT",
    summary: `Truck change approved: ${request.currentPlate || "—"} replaced with ${request.requestedPlate}.`,
    before: { plate: request.currentPlate },
    after: { plate: request.requestedPlate, status: "APPROVED" },
  });
  await resolveTruckChangeAlert(request.id, actor.id);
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
  if (!row) throw new OfficeError("This BL has no loading plan to undo", 404);
  const passIds = [...new Set(rows.map((item) => item.gatePassId).filter((id): id is string => Boolean(id)))];
  await prisma.fieldLoading.deleteMany({ where: { blId: row.blId } });
  for (const passId of passIds) {
    const left = await prisma.fieldLoading.count({ where: { gatePassId: passId } });
    if (!left) {
      try {
        await prisma.fieldGatePass.delete({ where: { id: passId } });
      } catch {
        /* the pass may already be gone */
      }
    }
  }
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

function editSnapshot(loading: { loadedOn: Date; loadedByName: string; notes: string; transportCompany: string; trucks: string; gateOutAt: Date | null }, line: { plate: string; ownerName: string; ownerPhone: string; source: string; truckId: string | null; gateOutAt: Date | null } | null, passNotes: string) {
  return {
    loadedOn: isoDate(loading.loadedOn),
    loadedByName: loading.loadedByName,
    notes: loading.notes,
    transportCompany: loading.transportCompany,
    trucks: loading.trucks,
    passNotes,
    plate: line?.plate || "",
    ownerName: line?.ownerName || "",
    ownerPhone: line?.ownerPhone || "",
    source: line?.source || "",
    truckId: line?.truckId || null,
    gateOutAt: line?.gateOutAt || loading.gateOutAt,
  };
}

/** Admin correction of a saved loading. Does not change Gate Out or delivery status. */
export async function editFieldLoading(actor: Principal, fields: Record<string, string>) {
  if (!canEditFieldLoading(actor)) throw new OfficeError("Only an Admin or Super Admin can edit a saved Field Loading record.", 403);
  const loading = await prisma.fieldLoading.findUnique({
    where: { id: fields.loadingId || "" },
    include: {
      bl: { select: { id: true, blNumber: true } },
      gatePass: { select: { id: true, notes: true, reference: true } },
      lines: { include: { truck: { select: { id: true, ownerName: true, ownerPhone: true, driverId: true, driver: { select: { id: true, name: true, phone: true } } } } } },
    },
  });
  if (!loading) throw new OfficeError("That Field Loading record was not found", 404);
  const lineId = (fields.lineId || "").trim();
  const line = lineId ? loading.lines.find((item) => item.id === lineId) || null : loading.lines[0] || null;
  if (lineId && !line) throw new OfficeError("That loading line was not found", 404);
  const pending = await prisma.fieldGateTruckChange.findFirst({
    where: {
      status: "PENDING",
      OR: [
        ...(line ? [{ lineId: line.id }] : []),
        { loadingId: loading.id, lineId: null },
      ],
    },
  });
  const staff = await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true } });
  const who = loadedByChoice(fields, staff);
  const today = nairobiToday();
  const issues = confirmLoadingIssues({ loadedOn: fields.loadedOn, loadedBy: who.name, today });
  if (issues.length) throw new OfficeError(issues[0]);
  const loadedOn = isoDate(fields.loadedOn);
  if (!loadedOn) throw new OfficeError("Loading date is required");
  const notes = (fields.notes || "").trim();
  const transportCompany = canonicalOwnerCompanyName(fields.transportCompany || "");
  const passNotes = (fields.passNotes || "").trim();
  const ownerName = canonicalOwnerCompanyName(fields.owner_0 || fields.ownerName || "");
  const driverPhone = (fields.phone_0 || fields.driverPhone || "").trim();
  const updateFleet = fields.updateFleet === "yes";
  const before = editSnapshot(loading, line, loading.gatePass?.notes || "");
  let nextLine = line ? { plate: line.plate, truckId: line.truckId, ownerName: line.ownerName, ownerPhone: line.ownerPhone, source: line.source } : null;
  if (line) {
    const fleet = await prisma.truck.findMany({ select: { id: true, registration: true } });
    const truckSubmitted = Boolean((fields.truck_0 || "").trim() || (fields.truckId_0 || "").trim() || fields.truckMode_0);
    const samePlate = plateKey(fields.truck_0 || line.plate) === plateKey(line.plate);
    const wanted = truckSubmitted && !(samePlate && (line.source === "OTHER" || (!line.truckId && line.ownerName)) && !(fields.owner_0 || "").trim())
      ? truckLine(fields, "0", line.containerNumber, fleet)
      : { containerNumber: line.containerNumber, plate: line.plate, truckId: line.truckId, ownerName: line.ownerName, ownerPhone: line.ownerPhone, source: line.source };
    const truckChanged = plateKey(wanted.plate) !== plateKey(line.plate) || (wanted.truckId || null) !== (line.truckId || null) || wanted.source !== (line.source || "");
    if (pending && truckChanged) throw new OfficeError("A truck change is waiting for Admin. Approve or reject it before changing the truck. You can still add the driver number and owner details.");
    nextLine = {
      plate: wanted.plate || line.plate,
      truckId: wanted.truckId,
      ownerName,
      ownerPhone: driverPhone,
      source: wanted.plate ? wanted.source : line.source,
    };
    if (!nextLine.plate) throw new OfficeError("Truck plate is required");
    const registered = findTruckByPlate(
      await prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true } }),
      nextLine.plate,
    );
    if (registered) {
      const identity = registeredTruckIdentity(registered);
      nextLine.truckId = registered.id;
      nextLine.plate = registered.registration;
      nextLine.source = "REGISTERED";
      nextLine.ownerName = identity.owner || nextLine.ownerName;
    } else {
      if (!nextLine.ownerName.trim()) throw new OfficeError("Truck owner is required");
      await enforceFieldTruckOwners([{ ...nextLine, containerNumber: line.containerNumber }], line.id, actor, fields.confirmSimilar === "1", line.ownerName);
    }
    await assertReservedContainerTruck({ blId: loading.bl.id, containerNumber: line.containerNumber, truckId: nextLine.truckId, otherTruck: nextLine.source === "OTHER" || !nextLine.truckId });
    await prisma.fieldLoadingTruck.update({
      where: { id: line.id },
      data: {
        plate: nextLine.plate,
        truckId: nextLine.truckId,
        ownerName: nextLine.ownerName,
        ownerPhone: nextLine.ownerPhone,
        source: nextLine.source,
      },
    });
    await refreshLoadingTrucks(loading.id);
    if (updateFleet && nextLine.truckId) {
      const truck = await prisma.truck.findUnique({ where: { id: nextLine.truckId }, include: { driver: true } });
      if (truck) {
        await prisma.truck.update({
          where: { id: truck.id },
          data: { ownerPhone: driverPhone || truck.ownerPhone },
        });
        if (truck.driverId) {
          await prisma.driver.update({ where: { id: truck.driverId }, data: { phone: driverPhone || truck.driver?.phone || null } });
        } else if (driverPhone) {
          const driver = await prisma.driver.create({ data: { name: ownerName || truck.registration, phone: driverPhone } });
          await prisma.truck.update({ where: { id: truck.id }, data: { driverId: driver.id } });
        }
      }
    }
  }
  await prisma.fieldLoading.update({
    where: { id: loading.id },
    data: {
      loadedOn: noon(loadedOn),
      loadedByName: who.name,
      loadedById: who.userId,
      notes,
      transportCompany,
    },
  });
  if (loading.gatePassId && fields.passNotes !== undefined) {
    await prisma.fieldGatePass.update({ where: { id: loading.gatePassId }, data: { notes: passNotes } });
  }
  const afterLoading = await prisma.fieldLoading.findUnique({ where: { id: loading.id }, include: { lines: true, gatePass: { select: { notes: true } } } });
  const afterLine = afterLoading?.lines.find((item) => item.id === line?.id) || null;
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "FieldLoading",
    entityId: loading.id,
    blId: loading.bl.id,
    module: "TRANSPORT",
    summary: `Field Loading edited for ${loading.bl.blNumber}${nextLine?.plate ? ` · ${nextLine.plate}` : ""}${driverPhone ? ` · driver ${driverPhone}` : ""}. Gate Out status was not changed.${updateFleet ? " Fleet truck and driver records were also updated." : " Only this loading line was updated."}`,
    before,
    after: afterLoading ? editSnapshot(afterLoading, afterLine, afterLoading.gatePass?.notes || "") : { driverPhone, updateFleet },
  });
}
