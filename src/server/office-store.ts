import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { isoDate, nairobiToday } from "@/lib/dates";
import { vesselStatusLabel } from "@/lib/kpa-vessels";
import { arrivalLabel, vesselKey } from "@/lib/vessel-arrival";
import { fileFlags, savedWithFlagNote, type FileFlag } from "@/lib/file-flags";
import {
  accountingBreakdown,
  accountingIssues,
  amountOrZero,
  containerSummary,
  invoiceSlot,
  missingInvoices,
  type InvoiceFile,
  clientIssues,
  clientLabel,
  blNumberIssue,
  duplicateBl,
  dischargeCountIssue,
  earliestDate,
  etaInRange,
  entryIssues,
  fieldChanges,
  filePhase,
  clearanceIssues,
  clearanceLabel,
  effectiveClearance,
  entryLocksClearance,
  destinationChoiceIssue,
  destinationKey,
  finalDestinationIssue,
  listedDestination,
  normalizeTown,
  statementContainerCount,
  statementDestination,
  transportRateFromTotal,
  updatesStage,
  isPriority,
  dangerousCargoIssue,
  freeDaysForTypes,
  hasOpenTop,
  blankContainerTypeBlocks,
  containerWeightIssue,
  parseContainerKind,
  reeferPlugDays,
  storageClock,
  goodsDescriptionIssue,
  isoContainerWarning,
  sortAwaiting,
  type AccountingDraft,
  type CargoChoice,
  type MoneyCurrency,
} from "@/lib/office";
import { getSettings } from "@/server/queries";
import { officeAccessWhere, viewerPrincipal, visibleFileId } from "@/server/client-access";
import { canCorrectFinalDestination, canEditUpdates, permissionsFor, type Principal } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";

export class OfficeError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const HOUSE = "CARGOKING FILES";

function day(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = isoDate(value);
  if (!iso) return null;
  return new Date(`${iso}T12:00:00.000Z`);
}

async function houseClientId() {
  const found = await prisma.client.findFirst({ where: { name: HOUSE } });
  if (found) return found.id;
  const created = await prisma.client.create({ data: { name: HOUSE, demo: true } });
  return created.id;
}

async function shippingLineId(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const found = await prisma.shippingLine.findFirst({ where: { name: { equals: trimmed, mode: "insensitive" } } });
  if (found) return found.id;
  const created = await prisma.shippingLine.create({ data: { name: trimmed } });
  return created.id;
}

async function consigneeId(name: string) {
  const trimmed = name.trim();
  const found = await prisma.consignee.findFirst({ where: { name: { equals: trimmed, mode: "insensitive" } } });
  if (found) return found.id;
  const created = await prisma.consignee.create({ data: { name: trimmed, demo: true } });
  return created.id;
}

type BlWithBits = {
  id: string;
  blNumber: string;
  goodsDescription?: string | null;
  dangerousCargo?: boolean | null;
  imdgClass?: string | null;
  unNumber?: string | null;
  dangerousConfirmedBy?: string | null;
  dangerousConfirmedAt?: Date | null;
  cargoType: "CONTAINERISED" | "LOOSE" | "MIXED";
  eta: Date | null;
  dateReceived: Date | null;
  dischargeDate?: Date | null;
  dischargeEstimated?: boolean;
  gateInDate: Date | null;
  gateEstimated?: boolean;
  vesselArrivedAt?: Date | null;
  vesselArrivalSource?: string | null;
  vesselArrivalHold?: boolean;
  vesselArrivedBy?: { name: string } | null;
  vessel?: string | null;
  voyage?: string | null;
  closedAt?: Date | null;
  shippingLine?: { name: string } | null;
  vesselChecks?: { status: string; berth: string | null; detail: string; checkedAt: Date; sourceUrl: string; portEta?: Date | null; vessel?: string | null; voyage?: string | null }[];
  looseWeightKg: { toString(): string } | number | null;
  looseCbm: { toString(): string } | number | null;
  officeClient: string | null;
  officeClientOther: string | null;
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryRegisteredAt?: Date | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  finalDestinationTown?: string | null;
  consignee: { name: string };
  containers: { id: string; number: string; size: string; containerType?: string | null; transportType?: string | null; dg?: boolean | null; weightKg?: { toString(): string } | number | null; gatedInDate?: Date | null; gateEstimated?: boolean; dischargeDate?: Date | null; dischargeEstimated?: boolean }[];
  accounting: null | {
    portCfs: { toString(): string } | number;
    shippingAmount: { toString(): string } | number;
    shippingCurrency: string;
    kraFacilitation: { toString(): string } | number;
    operations: { toString(): string } | number;
    transportation: { toString(): string } | number;
    transportPerContainer?: { toString(): string } | number | null;
    containerCount?: number | null;
    destination: string;
    extraTransport: { toString(): string } | number;
    extras: { id: string; description: string; amount: { toString(): string } | number; sort: number }[];
  };
  attachments?: { id: string; slotKey: string; fileName: string; version: number; uploadedById: string; uploadedAt: Date | string; superseded: boolean }[];
};

function num(value: { toString(): string } | number | null | undefined): number | null {
  if (value == null) return null;
  return Number(value);
}

export type UpdateRow = {
  id: string;
  blNumber: string;
  goodsDescription: string;
  dangerousCargo: boolean | null;
  imdgClass: string | null;
  unNumber: string | null;
  dangerousConfirmedBy: string | null;
  dangerousConfirmedAt: string | null;
  openTop: boolean;
  consigneeName: string;
  clientKey: string;
  clientOther: string;
  clientLabel: string;
  cargoType: CargoChoice;
  summary: string;
  dateReceived: string | null;
  eta: string | null;
  dischargeDate: string | null;
  dischargeEstimated: boolean;
  gateInDate: string | null;
  gateEstimated: boolean;
  vesselArrival: string;
  vessel: string;
  voyage: string;
  shippingLine: string;
  phase: "awaiting" | "discharged" | "gated-in";
  vesselCheck: string;
  portEta: string | null;
  portStatus: string | null;
  flags: FileFlag[];
  entryStatus: string | null;
  entryNumber: string;
  entryRegisteredAt: string | null;
  entryStation: string | null;
  clearanceStation: string;
  clearanceStationOther: string;
  clearanceLabel: string;
  finalDestinationTown: string;
  dischargedCount: number;
  containerCount: number;
  storage: { daysLeft: number; overdue: boolean; tone: "green" | "amber" | "red" } | null;
  priority: boolean;
  discharged: boolean;
  entryRegistered: boolean;
  weightKg: number | null;
  cbm: number | null;
  containers: { id: string; size: string; number: string; kind: string; transportType?: string | null; dg?: boolean | null; warning: string | null; gatedInDate: string | null; gateEstimated: boolean; dischargeDate: string | null; dischargeEstimated: boolean; weightKg: number | null }[];
  reefer: boolean;
  plugDays: number | null;
  plugSince: string | null;
};

export type AccountingRow = UpdateRow & {
  draft: AccountingDraft;
  totalKsh: number;
  shippingKsh: number;
  invoices: InvoiceFile[];
  missingInvoiceLabels: string[];
};

const updateInclude = {
  consignee: true,
  shippingLine: true,
  containers: { orderBy: { number: "asc" as const } },
  vesselArrivedBy: { select: { name: true } },
  vesselChecks: { orderBy: { checkedAt: "desc" as const }, take: 1 },
  accounting: { include: { extras: { orderBy: { sort: "asc" as const } } } },
};

const accountingInclude = {
  ...updateInclude,
  attachments: { where: { slotKey: { startsWith: "invoice:" } }, orderBy: { version: "desc" as const } },
};

function matchingCheck<T extends { vessel?: string | null; voyage?: string | null }>(check: T | null | undefined, vessel?: string | null, voyage?: string | null): T | null {
  if (!check) return null;
  if (check.vessel && check.voyage) {
    if ((check.vessel || "").trim().toUpperCase() !== (vessel || "").trim().toUpperCase()) return null;
    if ((check.voyage || "").trim().toUpperCase() !== (voyage || "").trim().toUpperCase()) return null;
  }
  return check;
}

function toUpdate(bl: BlWithBits, today: string): UpdateRow {
  const loose = bl.cargoType === "LOOSE";
  const containers = bl.containers.map((container) => ({
    id: container.id,
    size: container.size,
    number: container.number,
    kind: parseContainerKind(container.containerType) || "",
    transportType: container.transportType,
    dg: container.dg,
    warning: isoContainerWarning(container.number),
    gatedInDate: isoDate(container.gatedInDate),
    gateEstimated: Boolean(container.gateEstimated && container.gatedInDate),
    dischargeDate: isoDate(container.dischargeDate),
    dischargeEstimated: Boolean(container.dischargeEstimated && container.dischargeDate),
    weightKg: num(container.weightKg),
  }));
  const reefer = containers.some((container) => container.kind === "REEFER");
  const fileDischarge = loose ? isoDate(bl.dischargeDate) : earliestDate(containers.map((container) => container.dischargeDate));
  const dischargeEstimated = loose ? Boolean(bl.dischargeEstimated && fileDischarge) : Boolean(containers.find((container) => container.dischargeDate === fileDischarge)?.dischargeEstimated);
  const dischargedCount = containers.filter((container) => container.dischargeDate).length;
  const discharge = containers.find((container) => container.kind === "REEFER")?.dischargeDate || fileDischarge;
  const storageGate = loose ? isoDate(bl.gateInDate) : earliestDate(containers.map((container) => container.gatedInDate));
  const gateEstimated = loose ? Boolean(bl.gateEstimated && storageGate) : Boolean(containers.find((container) => container.gatedInDate === storageGate)?.gateEstimated);
  const station = effectiveClearance(bl);
  const phase = filePhase({ dischargeDate: fileDischarge, gateInDate: storageGate });
  const freeDays = freeDaysForTypes(containers.map((container) => container.kind), bl.dangerousCargo);
  const check = matchingCheck(bl.vesselChecks?.[0], bl.vessel, bl.voyage);
  const checkLabel = check
    ? check.status === "CHECK_FAILED"
      ? `Check failed${check.detail && check.detail !== "check failed" ? ` · ${check.detail}` : ""}`
      : vesselStatusLabel(check.status, check.berth)
    : "";
  const portEta = check && check.status !== "CHECK_FAILED" && check.status !== "NOT_FOUND" ? isoDate(check.portEta) : null;
  const portStatus = check && check.status !== "CHECK_FAILED" && check.status !== "NOT_FOUND" ? check.status : null;
  const flags = fileFlags({
    today,
    fileEta: isoDate(bl.eta),
    portEta,
    portStatus,
    dischargeDate: fileDischarge,
    gateInDates: [storageGate, ...containers.map((container) => container.gatedInDate)],
  });
  return {
    id: bl.id,
    blNumber: bl.blNumber,
    goodsDescription: (bl.goodsDescription || "").trim(),
    dangerousCargo: bl.dangerousCargo ?? null,
    imdgClass: bl.imdgClass ?? null,
    unNumber: bl.unNumber ?? null,
    dangerousConfirmedBy: bl.dangerousConfirmedBy ?? null,
    dangerousConfirmedAt: bl.dangerousConfirmedAt ? bl.dangerousConfirmedAt.toISOString() : null,
    openTop: hasOpenTop(containers.map((container) => container.kind)),
    reefer,
    plugDays: reefer ? reeferPlugDays(discharge, today) : null,
    plugSince: reefer ? discharge : null,
    consigneeName: bl.consignee.name,
    clientKey: bl.officeClient ?? "",
    clientOther: bl.officeClientOther ?? "",
    clientLabel: clientLabel(bl.officeClient, bl.officeClientOther),
    cargoType: loose ? "LOOSE" : "CONTAINERIZED",
    summary: loose
      ? `${num(bl.looseWeightKg) ?? 0} KGS · ${num(bl.looseCbm) ?? 0} CBM`
      : containerSummary(containers) || "—",
    dateReceived: isoDate(bl.dateReceived),
    eta: isoDate(bl.eta),
    dischargeDate: fileDischarge,
    dischargeEstimated,
    gateInDate: storageGate,
    gateEstimated,
    vesselArrival: arrivalLabel({ arrivedAt: bl.vesselArrivedAt, source: bl.vesselArrivalSource, hold: Boolean(bl.vesselArrivalHold), by: bl.vesselArrivedBy?.name }),
    vessel: (bl.vessel || "").trim(),
    voyage: (bl.voyage || "").trim(),
    shippingLine: bl.shippingLine?.name || "",
    phase,
    vesselCheck: checkLabel,
    portEta,
    portStatus,
    flags,
    entryStatus: bl.entryStatus ?? null,
    entryNumber: bl.officeEntryNumber ?? "",
    entryRegisteredAt: bl.entryRegisteredAt ? nairobiToday(bl.entryRegisteredAt) : null,
    entryStation: bl.entryStation ?? null,
    clearanceStation: station.station,
    clearanceStationOther: station.other,
    clearanceLabel: clearanceLabel(station.station, station.other),
    finalDestinationTown: (bl.finalDestinationTown || "").trim(),
    dischargedCount,
    containerCount: containers.length,
    storage: storageGate ? storageClock(storageGate, today, freeDays) : null,
    priority: isPriority(isoDate(bl.eta), fileDischarge, today),
    discharged: dischargedCount > 0,
    entryRegistered: bl.entryStatus === "REGISTERED",
    weightKg: num(bl.looseWeightKg),
    cbm: num(bl.looseCbm),
    containers,
  };
}

function toAccounting(bl: BlWithBits, today: string, fxRate: number, names: Map<string, string>): AccountingRow {
  const update = toUpdate(bl, today);
  const sheet = bl.accounting;
  const files = bl.attachments ?? [];
  const attached: Record<string, boolean> = {};
  for (const file of files) {
    if (file.superseded) continue;
    const key = file.slotKey.replace(/^invoice:/, "");
    attached[key] = true;
  }
  const draft: AccountingDraft = {
    cargoType: update.cargoType,
    portCfs: num(sheet?.portCfs) ?? 0,
    shippingAmount: num(sheet?.shippingAmount) ?? 0,
    shippingCurrency: sheet?.shippingCurrency === "USD" ? "USD" : "KSH",
    kraFacilitation: num(sheet?.kraFacilitation) ?? 0,
    operations: num(sheet?.operations) ?? 0,
    transportation: num(sheet?.transportation) ?? 0,
    destination: statementDestination(bl.finalDestinationTown, sheet?.destination),
    transportPerContainer: transportRateFromTotal(num(sheet?.transportation) ?? 0, sheet?.containerCount ?? update.containerCount, sheet?.transportPerContainer == null ? null : num(sheet.transportPerContainer)),
    containerCount: statementContainerCount(update.containerCount),
    extraTransport: num(sheet?.extraTransport) ?? 0,
    other: (sheet?.extras ?? []).map((line) => ({ description: line.description, amount: num(line.amount) ?? 0 })),
    fxRate,
  };
  const money = accountingBreakdown(draft);
  const invoices: InvoiceFile[] = files.map((file) => ({
    id: file.id,
    fieldKey: file.slotKey.replace(/^invoice:/, ""),
    fileName: file.fileName,
    version: file.version,
    uploadedBy: names.get(file.uploadedById) ?? "Staff",
    uploadedAt: file.uploadedAt instanceof Date ? file.uploadedAt.toISOString() : String(file.uploadedAt),
    superseded: file.superseded,
  }));
  return {
    ...update,
    draft,
    totalKsh: money.totalKsh,
    shippingKsh: money.shippingKsh,
    invoices,
    missingInvoiceLabels: missingInvoices(draft, attached).map((item) => item.label),
  };
}

const updatesSource = cache(async (userId: string) => {
  const user = await viewerPrincipal(userId);
  const today = nairobiToday();
  if (!user) return { today, rows: [] as ReturnType<typeof toUpdate>[] };
  const access = await officeAccessWhere(user, "UPDATES");
  const rows = await prisma.billOfLading.findMany({ where: { AND: [{ closedAt: null }, access] }, include: updateInclude, orderBy: { createdAt: "desc" } });
  return { today, rows: rows.map((row) => toUpdate(row as BlWithBits, today)) };
});

export async function listUpdates(user: Principal, tab: "all" | "vessel" | "discharge" | "gate" | "registered") {
  const { today, rows } = await updatesSource(user.id);
  let mapped = rows;
  const stageOf = (row: UpdateRow) => updatesStage({ entryNumber: row.entryNumber, eta: row.eta, dischargeDate: row.dischargeDate, gateInDate: row.gateInDate, today });
  if (tab !== "all") mapped = mapped.filter((row) => stageOf(row) === tab);
  if (tab === "all") mapped = mapped.filter((row) => stageOf(row) === "all");
  if (tab === "discharge") mapped = sortAwaiting(mapped);
  if (tab === "gate") mapped = mapped.sort((a, b) => (b.gateInDate ?? b.dischargeDate ?? b.eta ?? "").localeCompare(a.gateInDate ?? a.dischargeDate ?? a.eta ?? ""));
  if (tab === "vessel") mapped = mapped.sort((a, b) => (a.eta ?? "").localeCompare(b.eta ?? ""));
  if (tab === "registered") mapped = mapped.sort((a, b) => (b.gateInDate ?? "").localeCompare(a.gateInDate ?? ""));
  return { today, rows: mapped };
}

async function principalOf(actorId: string): Promise<Principal> {
  const user = await prisma.user.findUnique({ where: { id: actorId }, include: { roles: { include: { role: true } } } });
  if (!user) throw new OfficeError("Sign in required", 401);
  const roleKeys = user.roles.map((row) => row.role.key);
  return { id: user.id, name: user.name, email: user.email, roleKeys, permissions: permissionsFor(roleKeys), updatesEditor: user.updatesEditor, ownFleetAllocator: user.ownFleetAllocator, sparesManager: user.sparesManager, jobCardClerk: user.jobCardClerk };
}

export async function saveFinalDestinationTown(actorId: string, blId: string, town: string) {
  const actor = await principalOf(actorId);
  if (!canCorrectFinalDestination(actor)) throw new OfficeError("Only Admin or the Updates team can correct Final Destination Town", 403);
  if (!(await visibleFileId(actor, blId, "UPDATES"))) throw new OfficeError("BL not found", 404);
  const problem = finalDestinationIssue(town);
  if (problem) throw new OfficeError(problem);
  const previous = await prisma.billOfLading.findUnique({ where: { id: blId }, select: { finalDestinationTown: true, closedAt: true } });
  if (!previous) throw new OfficeError("BL not found", 404);
  if (previous.closedAt) throw new OfficeError("This file is closed");
  const next = await listedDestinationOrThrow(town, previous.finalDestinationTown);
  await prisma.billOfLading.update({ where: { id: blId }, data: { finalDestinationTown: next } });
  await prisma.accountingSheet.updateMany({ where: { blId }, data: { destination: next } });
  return { finalDestinationTown: next, previous: previous.finalDestinationTown || "" };
}

export async function listActiveDestinationCities(): Promise<string[]> {
  const rows = await prisma.tripRate.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { name: true } });
  return rows.map((row) => row.name);
}

async function listedDestinationOrThrow(town: string | null | undefined, previous?: string | null): Promise<string> {
  const towns = await listActiveDestinationCities();
  const problem = destinationChoiceIssue(town, towns, previous);
  if (problem) throw new OfficeError(problem);
  if (previous && destinationKey(previous) === destinationKey(town)) return previous;
  return normalizeTown(listedDestination(town, towns) || town || "");
}

async function requireUpdatesEditor(actorId: string) {
  const actor = await principalOf(actorId);
  if (!canEditUpdates(actor)) throw new OfficeError("Updates is read only for this account", 403);
  return actor;
}

export async function acceptPortEta(actorId: string, blId: string) {
  await requireUpdatesEditor(actorId);
  if (!(await visibleFileId(await principalOf(actorId), blId, "UPDATES"))) throw new OfficeError("BL not found", 404);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId } });
  if (!bl) throw new OfficeError("BL not found", 404);
  const check = matchingCheck(await prisma.vesselCheck.findFirst({ where: { blId: bl.id }, orderBy: { checkedAt: "desc" } }), bl.vessel, bl.voyage);
  const port = check && check.status !== "CHECK_FAILED" && check.status !== "NOT_FOUND" ? isoDate(check.portEta) : null;
  if (!port) throw new OfficeError("There is no port ETA to accept");
  const previous = isoDate(bl.eta) || "";
  if (previous === port) return;
  await prisma.billOfLading.update({ where: { id: bl.id }, data: { eta: day(port) } });
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "CLEARING",
    summary: `Accepted the port ETA for ${bl.blNumber}. ETA: ${previous || "blank"} -> ${port}`,
    before: { ETA: previous },
    after: { ETA: port },
  });
}

export async function saveEntry(
  actorId: string,
  blId: string,
  input: { status: string; entryNumber: string; station: string; gates: { id: string; gatedInDate: string }[] },
) {
  await requireUpdatesEditor(actorId);
  if (!(await visibleFileId(await principalOf(actorId), blId, "UPDATES"))) throw new OfficeError("BL not found", 404);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { containers: { select: { dischargeDate: true } } } });
  if (!bl) throw new OfficeError("BL not found", 404);
  if (!bl.containers.some((container) => container.dischargeDate)) throw new OfficeError("Entry registration opens after a container is discharged");
  const issues = entryIssues({ ...input, previousEntryNumber: bl.officeEntryNumber });
  if (issues.length) throw new OfficeError(issues[0]);
  const registered = input.status === "REGISTERED";
  const locked = registered ? effectiveClearance({
    entryStatus: "REGISTERED",
    officeEntryNumber: input.entryNumber,
    entryStation: input.station,
    clearanceStation: bl.clearanceStation,
    clearanceStationOther: bl.clearanceStationOther,
  }) : null;
  const beforeStation = clearanceLabel(bl.clearanceStation, bl.clearanceStationOther);
  const afterStation = locked ? clearanceLabel(locked.station, locked.other) : beforeStation;
  await prisma.billOfLading.update({
    where: { id: bl.id },
    data: {
      entryStatus: input.status,
      officeEntryNumber: registered ? input.entryNumber.trim() : null,
      entryRegisteredAt: registered ? bl.entryRegisteredAt ?? new Date() : null,
      entryStation: registered ? input.station : null,
      ...(locked ? { clearanceStation: locked.station, clearanceStationOther: locked.station === "OTHER" ? locked.other : null } : {}),
    },
  });
  if (registered) {
    await prisma.accountingSheet.updateMany({ where: { blId: bl.id }, data: { entryNumber: input.entryNumber.trim() } });
  }
  for (const gate of input.gates) {
    if (!gate.id) continue;
    await prisma.container.updateMany({ where: { id: gate.id, blId: bl.id }, data: { gatedInDate: day(gate.gatedInDate) } });
  }
  const stationNote = locked && beforeStation !== afterStation ? `. Station of clearance ${beforeStation} -> ${afterStation}` : "";
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "CLEARING",
    summary: registered ? `Entry registered ${input.entryNumber.trim()} at ${input.station}${stationNote}` : "Entry marked Not Registered",
    before: locked ? { "Station of Clearance": beforeStation } : undefined,
    after: locked ? { "Station of Clearance": afterStation } : undefined,
  });
}

export async function getUpdate(user: Principal, id: string) {
  const today = nairobiToday();
  const access = await officeAccessWhere(user, "UPDATES");
  const row = await prisma.billOfLading.findFirst({ where: { AND: [{ OR: [{ id }, { blNumber: id }] }, access] }, include: updateInclude });
  if (!row) return null;
  return toUpdate(row as BlWithBits, today);
}

async function nameMap() {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });
  return new Map(users.map((user) => [user.id, user.name]));
}

export async function listAccounting() {
  const today = nairobiToday();
  const [settings, names] = await Promise.all([getSettings(), nameMap()]);
  const rows = await prisma.billOfLading.findMany({ where: { gateInDate: { not: null } }, include: accountingInclude, orderBy: { gateInDate: "desc" } });
  return rows.map((row) => toAccounting(row as BlWithBits, today, settings.usdToKsh, names));
}

export async function getAccounting(id: string) {
  const today = nairobiToday();
  const [settings, names] = await Promise.all([getSettings(), nameMap()]);
  const row = await prisma.billOfLading.findFirst({ where: { OR: [{ id }, { blNumber: id }] }, include: accountingInclude });
  if (!row || !row.gateInDate) return null;
  return { row: toAccounting(row as BlWithBits, today, settings.usdToKsh, names), fxRate: settings.usdToKsh };
}

export type FileInput = {
  blNumber: string;
  goodsDescription?: string | null;
  consigneeName: string;
  client: string;
  clientOther?: string | null;
  cargoType: CargoChoice;
  dateReceived: string | null;
  eta: string | null;
  dischargeDate?: string | null;
  gateInDate: string | null;
  dischargeStatus?: string | null;
  dischargedCount?: number | null;
  vessel?: string | null;
  voyage?: string | null;
  shippingLine?: string | null;
  containers: { size: string; number: string; kind?: string | null; dischargeDate?: string | null; gatedInDate?: string | null; weightKg?: string | number | null }[];
  dangerousCargo?: string | null;
  imdgClass?: string | null;
  unNumber?: string | null;
  weightKg: number | null;
  cbm: number | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  finalDestinationTown?: string | null;
};

/** Copy a container gate-in onto the file when Updates stored it only on the container lines. */
export async function backfillDeliveryGateIn(): Promise<number> {
  const rows = await prisma.billOfLading.findMany({
    where: { gateInDate: null, containers: { some: { gatedInDate: { not: null } } } },
    select: { id: true, containers: { select: { gatedInDate: true } } },
  });
  let updated = 0;
  for (const row of rows) {
    const gate = earliestDate(row.containers.map((container) => isoDate(container.gatedInDate)));
    if (!gate) continue;
    const when = new Date(`${gate}T12:00:00.000Z`);
    await prisma.billOfLading.update({ where: { id: row.id }, data: { gateInDate: when, arrivalDate: when } });
    updated += 1;
  }
  if (updated) console.info(`delivery gate-in backfill updated=${updated}`);
  return updated;
}

/**
 * Existing open files whose registered entry station differs from the file station
 * pick up the entry station. Closed files and fully delivered shipments keep the stored station.
 */
export async function backfillEntryClearanceStations(): Promise<number> {
  const { deliveredCovered, fieldLoadPack } = await import("@/lib/field-loading");
  const rows = await prisma.billOfLading.findMany({
    where: {
      closedAt: null,
      entryStatus: "REGISTERED",
      AND: [{ officeEntryNumber: { not: null } }, { NOT: { officeEntryNumber: "" } }],
      entryStation: { not: null },
    },
    select: {
      id: true,
      entryStatus: true,
      officeEntryNumber: true,
      entryStation: true,
      clearanceStation: true,
      clearanceStationOther: true,
      containers: { select: { number: true } },
      fieldLoadings: { select: { gateOutAt: true, lines: { select: { containerNumber: true, gateOutAt: true } } } },
    },
  });
  let updated = 0;
  for (const row of rows) {
    if (!entryLocksClearance(row)) continue;
    const packs = row.fieldLoadings.map((loading) => fieldLoadPack(loading));
    if (deliveredCovered(row.containers.map((container) => container.number), packs)) continue;
    const next = effectiveClearance(row);
    const sameStation = (row.clearanceStation || "") === next.station;
    const sameOther = (row.clearanceStationOther || "") === (next.station === "OTHER" ? next.other : "");
    if (sameStation && sameOther) continue;
    await prisma.billOfLading.update({
      where: { id: row.id },
      data: { clearanceStation: next.station, clearanceStationOther: next.station === "OTHER" ? next.other : null },
    });
    updated += 1;
  }
  if (updated) console.info(`entry clearance station backfill updated=${updated}`);
  return updated;
}

export async function saveUpdateFile(input: FileInput & { demo?: boolean }, existingId?: string, actorId?: string) {
  if (actorId) await requireUpdatesEditor(actorId);
  const blNumber = input.blNumber.trim();
  const blProblem = input.demo && !/\d/.test(blNumber) ? null : blNumberIssue(blNumber, input.consigneeName, input.client, input.clientOther);
  if (blProblem) throw new OfficeError(blProblem);
  const goodsProblem = goodsDescriptionIssue(input.goodsDescription);
  if (goodsProblem) throw new OfficeError(goodsProblem);
  const goodsDescription = (input.goodsDescription || "").trim();
  const dangerProblem = dangerousCargoIssue(input.dangerousCargo, input.imdgClass);
  if (dangerProblem) throw new OfficeError(dangerProblem);
  const dangerous = input.dangerousCargo === "yes";
  if (!input.consigneeName.trim()) throw new OfficeError("Consignee name is required");
  if (!input.dateReceived) throw new OfficeError("Date received is required");
  const townProblem = finalDestinationIssue(input.finalDestinationTown);
  if (townProblem) throw new OfficeError(townProblem);
  const previousTown = existingId
    ? (await prisma.billOfLading.findUnique({ where: { id: existingId }, select: { finalDestinationTown: true } }))?.finalDestinationTown
    : null;
  const finalDestinationTown = await listedDestinationOrThrow(input.finalDestinationTown, previousTown);
  if (!input.eta) throw new OfficeError("ETA date is required");
  const clientProblem = clientIssues(input.client || "", input.clientOther || "");
  if (clientProblem.length) throw new OfficeError(clientProblem[0]);
  const currentEntry = existingId
    ? await prisma.billOfLading.findUnique({
      where: { id: existingId },
      select: { entryStatus: true, officeEntryNumber: true, entryStation: true, clearanceStation: true, clearanceStationOther: true },
    })
    : null;
  const lockedStation = currentEntry && entryLocksClearance(currentEntry) ? effectiveClearance(currentEntry) : null;
  const station = lockedStation?.station || (input.clearanceStation || "CNT/PORT CLEARANCE").trim();
  const stationOther = lockedStation ? lockedStation.other : (station === "OTHER" ? (input.clearanceStationOther || "").trim() : "");
  const stationProblem = lockedStation ? [] : clearanceIssues(station, stationOther);
  if (stationProblem.length) throw new OfficeError(stationProblem[0]);
  const numbers = (await prisma.billOfLading.findMany({ select: { blNumber: true, id: true } })).filter((row) => row.id !== existingId).map((row) => row.blNumber);
  if (duplicateBl(numbers, blNumber)) throw new OfficeError("This BL number already exists", 409);

  const previousContainers = existingId
    ? await prisma.container.findMany({ where: { blId: existingId }, select: { number: true, containerType: true, weightKg: true } })
    : [];
  if (input.cargoType === "CONTAINERIZED") {
    input.containers.forEach((line, index) => {
      const stored = previousContainers.find((container) => container.number === line.number.trim().toUpperCase());
      if (blankContainerTypeBlocks(line.kind, stored ? stored.containerType : "new")) {
        throw new OfficeError(`Container ${index + 1}: select a container type.`, 400);
      }
    });
  }
  let containers = input.containers.map((line) => ({
    size: (line.size || "40FT").toUpperCase(),
    number: line.number.trim().toUpperCase(),
    kind: parseContainerKind(line.kind) || "",
    dischargeDate: (line.dischargeDate || "").trim(),
    gatedInDate: (line.gatedInDate || "").trim(),
    weightKg: line.weightKg,
  }));
  const dischargeStatus = input.cargoType === "CONTAINERIZED" && input.dischargeStatus === "DISCHARGED" ? "DISCHARGED" : "NONE_DISCHARGED";
  const dischargedCount = dischargeStatus === "DISCHARGED" ? Number(input.dischargedCount) : null;
  if (input.cargoType === "CONTAINERIZED") {
    const countIssue = dischargeCountIssue(dischargeStatus, dischargedCount, containers.map((line) => line.dischargeDate));
    if (countIssue) throw new OfficeError(countIssue);
  }
  if (input.cargoType === "CONTAINERIZED") {
    if (containers.length === 0) throw new OfficeError("Enter the container count and size");
    if (containers.some((line) => !line.number)) throw new OfficeError("Every container needs its container number");
    const unique = new Set(containers.map((line) => line.number));
    if (unique.size !== containers.length) throw new OfficeError("Container numbers on this BL must be different");
    containers.forEach((line) => {
      const issue = containerWeightIssue(line.weightKg, true);
      if (issue) throw new OfficeError(issue);
    });
  } else {
    containers = [];
    if (input.weightKg == null || input.cbm == null) throw new OfficeError("Loose cargo needs weight (KGS) and total CBM");
  }

  const clientId = await houseClientId();
  const consignee = await consigneeId(input.consigneeName);
  const lineId = await shippingLineId(input.shippingLine || "");
  const storageGate = input.cargoType === "LOOSE" ? null : earliestDate(containers.map((line) => line.gatedInDate));
  const earliestDischarge = earliestDate(containers.map((line) => line.dischargeDate));
  const data = {
    blNumber,
    goodsDescription,
    dangerousCargo: dangerous,
    imdgClass: dangerous ? (input.imdgClass || "").trim() : null,
    unNumber: dangerous ? (input.unNumber || "").trim() || null : null,
    clientId,
    consigneeId: consignee,
    cargoType: input.cargoType === "LOOSE" ? ("LOOSE" as const) : ("CONTAINERISED" as const),
    dateReceived: day(input.dateReceived),
    eta: day(input.eta),
    vessel: (input.vessel || "").trim() || null,
    voyage: (input.voyage || "").trim() || null,
    shippingLineId: lineId,
    ...(storageGate ? { arrivalDate: day(storageGate) } : {}),
    looseWeightKg: input.cargoType === "LOOSE" ? input.weightKg : null,
    looseCbm: input.cargoType === "LOOSE" ? input.cbm : null,
    officeClient: input.client.trim().toUpperCase(),
    officeClientOther: input.client.trim().toUpperCase() === "OTHER" ? (input.clientOther || "").trim() : null,
    clearanceStation: station,
    clearanceStationOther: station === "OTHER" ? stationOther : null,
    finalDestinationTown,
    dischargeStatus,
    dischargedCount: dischargeStatus === "DISCHARGED" ? dischargedCount : null,
    stage: storageGate || earliestDischarge ? ("ARRIVAL" as const) : ("DOCUMENTS" as const),
  };
  const warnings = containers.map((line) => isoContainerWarning(line.number)).filter((warning): warning is string => Boolean(warning));

  const containerData = (line: (typeof containers)[number]) => {
    const text = String(line.weightKg ?? "").trim();
    return {
      number: line.number,
      size: line.size,
      containerType: line.kind,
      transportType: line.kind === "OPEN_TOP" || line.kind === "FLAT_RACK" || line.kind === "REEFER" ? line.kind : "NORMAL",
      weightKg: text ? Number(text) : null,
    };
  };
  const staffDates = {
    eta: input.eta,
    containers: containers.map((line) => ({ number: line.number, dischargeDate: line.dischargeDate, gatedInDate: line.gatedInDate })),
  };
  if (existingId) {
    if (actorId && !(await visibleFileId(await principalOf(actorId), existingId, "UPDATES"))) throw new OfficeError("BL not found", 404);
    const previous = await prisma.billOfLading.findUnique({
      where: { id: existingId },
      include: { consignee: true, shippingLine: true, containers: { include: { emptyReturn: true } } },
    });
    if (!previous) throw new OfficeError("BL not found", 404);
    if (previous.closedAt) throw new OfficeError("This file is closed");
    const actor = actorId ? await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }) : null;
    const dangerChanged = previous.dangerousCargo !== dangerous || (previous.imdgClass || "") !== (data.imdgClass || "") || (previous.unNumber || "") !== (data.unNumber || "");
    const confirmedAt = new Date();
    const kept = new Set(containers.map((line) => line.number));
    for (const existing of previous.containers) {
      if (kept.has(existing.number)) continue;
      if (existing.emptyReturn) throw new OfficeError(`${existing.number} has an empty return and cannot be removed`);
      await prisma.container.delete({ where: { id: existing.id } });
    }
    for (const line of containers) {
      const existing = previous.containers.find((container) => container.number === line.number);
      if (existing) await prisma.container.update({ where: { id: existing.id }, data: containerData(line) });
      else await prisma.container.create({ data: { blId: existingId, ...containerData(line) } });
    }
    const { raiseSpecialCargoAlertsForBl } = await import("@/server/special-cargo");
    await raiseSpecialCargoAlertsForBl(existingId);
    const vesselChanged = vesselKey(previous.vessel, previous.voyage) !== vesselKey(data.vessel, data.voyage);
    await prisma.billOfLading.update({
      where: { id: existingId },
      data: {
        ...data,
        ...(dangerChanged ? { dangerousConfirmedBy: actor?.name || "Updates", dangerousConfirmedAt: confirmedAt } : {}),
        ...(vesselChanged ? { vesselArrivedAt: null, vesselArrivalSource: null, vesselArrivedById: null, vesselArrivalHold: false } : {}),
      },
    });
    const before = {
      "BL number": previous.blNumber,
      Consignee: previous.consignee.name,
      Client: clientLabel(previous.officeClient, previous.officeClientOther),
      "Date received": isoDate(previous.dateReceived) || "",
      "Description of Goods": (previous.goodsDescription || "").trim(),
      "Cargo type": previous.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
      ETA: isoDate(previous.eta) || "",
      "Discharge status": previous.dischargeStatus === "DISCHARGED" ? "DISCHARGED" : "NONE DISCHARGED",
      "How many discharged": previous.dischargedCount == null ? "" : String(previous.dischargedCount),
      Vessel: previous.vessel || "",
      Voyage: previous.voyage || "",
      "Shipping line": previous.shippingLine?.name || "",
      "Station of Clearance": clearanceLabel(previous.clearanceStation, previous.clearanceStationOther),
      Containers: previous.containers.map((container) => `${container.number} ${container.size} ${container.containerType}`).join(", "),
    };
    const after = {
      "BL number": blNumber,
      Consignee: input.consigneeName.trim(),
      Client: clientLabel(input.client, input.clientOther),
      "Date received": isoDate(data.dateReceived) || "",
      "Description of Goods": goodsDescription,
      "Cargo type": input.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
      ETA: isoDate(data.eta) || "",
      "Discharge status": dischargeStatus === "DISCHARGED" ? "DISCHARGED" : "NONE DISCHARGED",
      "How many discharged": dischargeStatus === "DISCHARGED" && dischargedCount != null ? String(dischargedCount) : "",
      Vessel: data.vessel || "",
      Voyage: data.voyage || "",
      "Shipping line": (input.shippingLine || "").trim(),
      "Station of Clearance": clearanceLabel(station, stationOther),
      Containers: containers.map((line) => `${line.number} ${line.size} ${line.kind} discharge ${line.dischargeDate || "blank"} gate-in ${line.gatedInDate || "blank"}`).join(", "),
    };
    const changes = fieldChanges(before, after);
    const dangerNote = dangerChanged ? `Dangerous cargo confirmed by ${actor?.name || "Updates"}, ${nairobiToday(confirmedAt)}: ${dangerous ? `Yes, Class ${data.imdgClass}` : "No"}.` : "";
    const latestCheck = matchingCheck(
      await prisma.vesselCheck.findFirst({ where: { blId: existingId }, orderBy: { checkedAt: "desc" } }),
      data.vessel,
      data.voyage,
    );
    const flagNote = savedWithFlagNote(fileFlags({
      today: nairobiToday(),
      fileEta: isoDate(data.eta),
      portEta: latestCheck && latestCheck.status !== "CHECK_FAILED" && latestCheck.status !== "NOT_FOUND" ? isoDate(latestCheck.portEta) : null,
      portStatus: latestCheck && latestCheck.status !== "CHECK_FAILED" && latestCheck.status !== "NOT_FOUND" ? latestCheck.status : null,
      dischargeDate: earliestDischarge,
      gateInDates: [storageGate, ...containers.map((line) => line.gatedInDate)],
    }));
    if (changes.length || dangerNote || flagNote) {
      await writeAudit({
        userId: actorId,
        action: "UPDATE",
        entity: "BillOfLading",
        entityId: existingId,
        blId: existingId,
        module: "CLEARING",
        summary: [`Updated ${blNumber}.`, ...changes, dangerNote, flagNote].filter(Boolean).join(" "),
        before,
        after,
      });
    }
    const { applyEstimatedPortDates } = await import("@/server/vessel-arrival");
    await applyEstimatedPortDates(existingId, staffDates);
    const saved = await prisma.billOfLading.findUnique({
      where: { id: existingId },
      select: { dischargeDate: true, containers: { select: { dischargeDate: true } } },
    });
    const savedDischarge = earliestDate([isoDate(saved?.dischargeDate), ...(saved?.containers || []).map((container) => isoDate(container.dischargeDate))]);
    return { id: existingId, warnings, tab: updatesStage({ entryNumber: previous.officeEntryNumber, eta: input.eta, dischargeDate: savedDischarge || earliestDischarge, today: nairobiToday() }) };
  }
  const created = await prisma.billOfLading.create({
    data: {
      ...data,
      demo: input.demo ?? false,
      containers: { create: containers.map(containerData) },
      dangerousConfirmedBy: (actorId ? (await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }))?.name : null) || "Updates",
      dangerousConfirmedAt: new Date(),
    },
  });
  await writeAudit({
    userId: actorId,
    action: "CREATE",
    entity: "BillOfLading",
    entityId: created.id,
    blId: created.id,
    module: "CLEARING",
    summary: `Created ${blNumber}. Dangerous cargo confirmed by ${created.dangerousConfirmedBy || "Updates"}, ${nairobiToday(created.dangerousConfirmedAt ?? new Date())}: ${dangerous ? `Yes, Class ${data.imdgClass}` : "No"}. Discharge status ${dischargeStatus === "DISCHARGED" ? `DISCHARGED, ${dischargedCount} of ${containers.length}` : "NONE DISCHARGED"}.`,
  });
  const { raiseSpecialCargoAlertsForBl } = await import("@/server/special-cargo");
  await raiseSpecialCargoAlertsForBl(created.id);
  const { applyEstimatedPortDates } = await import("@/server/vessel-arrival");
  await applyEstimatedPortDates(created.id, staffDates);
  return { id: created.id, warnings, tab: updatesStage({ eta: input.eta, dischargeDate: earliestDischarge, today: nairobiToday() }) };
}

export async function saveClearanceStation(actorId: string, blId: string, station: string, other: string) {
  await requireUpdatesEditor(actorId);
  if (!(await visibleFileId(await principalOf(actorId), blId, "UPDATES"))) throw new OfficeError("BL not found", 404);
  const key = station.trim();
  const name = key === "OTHER" ? other.trim() : "";
  const problem = clearanceIssues(key, name);
  if (problem.length) throw new OfficeError(problem[0]);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId } });
  if (!bl) throw new OfficeError("BL not found", 404);
  if (entryLocksClearance(bl)) throw new OfficeError("Station of registration is final. Change it on Entry registration.");
  const before = clearanceLabel(bl.clearanceStation, bl.clearanceStationOther);
  const after = clearanceLabel(key, name);
  if (before === after && (bl.clearanceStation || "") === key) return;
  await prisma.billOfLading.update({ where: { id: bl.id }, data: { clearanceStation: key, clearanceStationOther: key === "OTHER" ? name : null } });
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "CLEARING",
    summary: `Station of clearance for ${bl.blNumber} changed by ${actor?.name || "Updates"}: ${before} -> ${after}`,
    before: { "Station of Clearance": before },
    after: { "Station of Clearance": after },
  });
}

export async function saveAccounting(blId: string, raw: Record<string, unknown>) {
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { containers: { select: { gatedInDate: true, dischargeDate: true } } } });
  const gated = bl ? earliestDate(bl.containers.map((container) => isoDate(container.gatedInDate))) || isoDate(bl.gateInDate) : null;
  if (!bl || !gated) throw new OfficeError("Only a discharged BL can be costed", 404);
  const settings = await getSettings();
  const otherRaw = Array.isArray(raw.other) ? raw.other : [];
  const draft: AccountingDraft = {
    cargoType: bl.cargoType === "LOOSE" ? "LOOSE" : "CONTAINERIZED",
    portCfs: amountOrZero(raw.portCfs),
    shippingAmount: amountOrZero(raw.shippingAmount),
    shippingCurrency: raw.shippingCurrency === "USD" ? "USD" : "KSH",
    kraFacilitation: amountOrZero(raw.kraFacilitation),
    operations: amountOrZero(raw.operations),
    transportation: amountOrZero(raw.transportation),
    destination: String(raw.destination ?? "NAIROBI"),
    extraTransport: amountOrZero(raw.extraTransport),
    other: otherRaw.map((line) => {
      const row = line as { description?: string; amount?: unknown };
      return { description: String(row.description ?? ""), amount: amountOrZero(row.amount) };
    }),
    fxRate: settings.usdToKsh,
  };
  const currentInvoices = await prisma.attachment.findMany({
    where: { blId, superseded: false, slotKey: { startsWith: "invoice:" } },
    select: { slotKey: true },
  });
  const attached: Record<string, boolean> = {};
  for (const file of currentInvoices) attached[file.slotKey.slice("invoice:".length)] = true;
  const issues = accountingIssues(draft, attached);
  if (issues.length) throw new OfficeError(issues.join(". "));
  const extras = draft.other.filter((line) => line.description.trim());
  await prisma.accountingSheet.upsert({
    where: { blId },
    create: {
      blId,
      portCfs: draft.portCfs,
      shippingAmount: draft.shippingAmount,
      shippingCurrency: draft.shippingCurrency,
      kraFacilitation: draft.kraFacilitation,
      operations: draft.operations,
      transportation: draft.transportation,
      destination: draft.destination.trim().toUpperCase(),
      extraTransport: isNairobiSafe(draft.destination) ? 0 : draft.extraTransport,
      extras: { create: extras.map((line, index) => ({ description: line.description.trim(), amount: line.amount, sort: index })) },
    },
    update: {
      portCfs: draft.portCfs,
      shippingAmount: draft.shippingAmount,
      shippingCurrency: draft.shippingCurrency,
      kraFacilitation: draft.kraFacilitation,
      operations: draft.operations,
      transportation: draft.transportation,
      destination: draft.destination.trim().toUpperCase(),
      extraTransport: isNairobiSafe(draft.destination) ? 0 : draft.extraTransport,
      extras: { deleteMany: {}, create: extras.map((line, index) => ({ description: line.description.trim(), amount: line.amount, sort: index })) },
    },
  });
  return accountingBreakdown({ ...draft, destination: draft.destination.trim().toUpperCase() });
}

function isNairobiSafe(destination: string) {
  return destination.trim().toUpperCase() === "NAIROBI";
}

export async function setUsdRate(rate: number) {
  if (!(rate > 0)) throw new OfficeError("The USD rate must be greater than zero");
  const current = await getSettings();
  const value = { ...current, usdToKsh: rate, usdRateOn: nairobiToday() };
  await prisma.setting.upsert({
    where: { key: "app" },
    create: { key: "app", value },
    update: { value },
  });
}

export async function statementRows(consignee: string, from: string | null, to: string | null) {
  const rows = await listAccounting();
  const name = consignee.trim().toLowerCase();
  return rows.filter((row) => row.consigneeName.toLowerCase() === name && etaInRange(row.eta, from, to));
}

export type { MoneyCurrency };
