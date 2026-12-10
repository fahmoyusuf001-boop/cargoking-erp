import { prisma } from "@/lib/prisma";
import { isoDate, nairobiToday } from "@/lib/dates";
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
  duplicateBl,
  etaInRange,
  entryIssues,
  isDischarged,
  isPriority,
  dangerousCargoIssue,
  freeDaysForTypes,
  hasOpenTop,
  normalizeContainerKind,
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
  gateInDate: Date | null;
  looseWeightKg: { toString(): string } | number | null;
  looseCbm: { toString(): string } | number | null;
  officeClient: string | null;
  officeClientOther: string | null;
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryStation?: string | null;
  consignee: { name: string };
  containers: { id: string; number: string; size: string; containerType?: string | null; gatedInDate?: Date | null; dischargeDate?: Date | null }[];
  accounting: null | {
    portCfs: { toString(): string } | number;
    shippingAmount: { toString(): string } | number;
    shippingCurrency: string;
    kraFacilitation: { toString(): string } | number;
    operations: { toString(): string } | number;
    transportation: { toString(): string } | number;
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
  gateInDate: string | null;
  entryStatus: string | null;
  entryNumber: string;
  entryStation: string | null;
  storage: { daysLeft: number; overdue: boolean; tone: "green" | "amber" | "red" } | null;
  priority: boolean;
  discharged: boolean;
  entryRegistered: boolean;
  weightKg: number | null;
  cbm: number | null;
  containers: { id: string; size: string; number: string; kind: string; warning: string | null; gatedInDate: string | null; dischargeDate: string | null }[];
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
  containers: { orderBy: { number: "asc" as const } },
  accounting: { include: { extras: { orderBy: { sort: "asc" as const } } } },
};

const accountingInclude = {
  ...updateInclude,
  attachments: { where: { slotKey: { startsWith: "invoice:" } }, orderBy: { version: "desc" as const } },
};

function toUpdate(bl: BlWithBits, today: string): UpdateRow {
  const loose = bl.cargoType === "LOOSE";
  const containers = bl.containers.map((container) => ({
    id: container.id,
    size: container.size,
    number: container.number,
    kind: normalizeContainerKind(container.containerType),
    warning: isoContainerWarning(container.number),
    gatedInDate: isoDate(container.gatedInDate),
    dischargeDate: isoDate(container.dischargeDate),
  }));
  const reefer = containers.some((container) => container.kind === "REEFER");
  const discharge = containers.find((container) => container.kind === "REEFER")?.dischargeDate || isoDate(bl.gateInDate);
  const freeDays = freeDaysForTypes(containers.map((container) => container.kind), bl.dangerousCargo);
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
    gateInDate: isoDate(bl.gateInDate),
    entryStatus: bl.entryStatus ?? null,
    entryNumber: bl.officeEntryNumber ?? "",
    entryStation: bl.entryStation ?? null,
    storage: isoDate(bl.gateInDate) ? storageClock(isoDate(bl.gateInDate)!, today, freeDays) : null,
    priority: isPriority(isoDate(bl.eta), isoDate(bl.gateInDate), today),
    discharged: isDischarged(isoDate(bl.gateInDate)),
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
    destination: sheet?.destination || "NAIROBI",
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

export async function listUpdates(tab: "all" | "awaiting" | "discharged" | "registered") {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({ include: updateInclude, orderBy: { createdAt: "desc" } });
  let mapped = rows.map((row) => toUpdate(row as BlWithBits, today));
  if (tab === "awaiting") mapped = sortAwaiting(mapped.filter((row) => !row.discharged));
  if (tab === "discharged") mapped = mapped.filter((row) => row.discharged && !row.entryRegistered).sort((a, b) => (b.gateInDate ?? "").localeCompare(a.gateInDate ?? ""));
  if (tab === "registered") mapped = mapped.filter((row) => row.entryRegistered).sort((a, b) => (b.gateInDate ?? "").localeCompare(a.gateInDate ?? ""));
  return { today, rows: mapped };
}

export async function saveEntry(
  actorId: string,
  blId: string,
  input: { status: string; entryNumber: string; station: string; gates: { id: string; gatedInDate: string }[] },
) {
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId } });
  if (!bl?.gateInDate) throw new OfficeError("Entry registration opens after discharge");
  const issues = entryIssues(input);
  if (issues.length) throw new OfficeError(issues[0]);
  const registered = input.status === "REGISTERED";
  await prisma.billOfLading.update({
    where: { id: bl.id },
    data: {
      entryStatus: input.status,
      officeEntryNumber: registered ? input.entryNumber.trim() : null,
      entryStation: registered ? input.station : null,
    },
  });
  if (registered) {
    await prisma.accountingSheet.updateMany({ where: { blId: bl.id }, data: { entryNumber: input.entryNumber.trim() } });
  }
  for (const gate of input.gates) {
    if (!gate.id) continue;
    await prisma.container.updateMany({ where: { id: gate.id, blId: bl.id }, data: { gatedInDate: day(gate.gatedInDate) } });
  }
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "CLEARING",
    summary: registered ? `Entry registered ${input.entryNumber.trim()} at ${input.station}` : "Entry marked Not Registered",
  });
}

export async function getUpdate(id: string) {
  const today = nairobiToday();
  const row = await prisma.billOfLading.findFirst({ where: { OR: [{ id }, { blNumber: id }] }, include: updateInclude });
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
  gateInDate: string | null;
  containers: { size: string; number: string; kind?: string | null; dischargeDate?: string | null }[];
  dangerousCargo?: string | null;
  imdgClass?: string | null;
  unNumber?: string | null;
  weightKg: number | null;
  cbm: number | null;
};

export async function saveUpdateFile(input: FileInput & { demo?: boolean }, existingId?: string, actorId?: string) {
  const blNumber = input.blNumber.trim();
  if (!blNumber) throw new OfficeError("BL number is required");
  const goodsProblem = goodsDescriptionIssue(input.goodsDescription);
  if (goodsProblem) throw new OfficeError(goodsProblem);
  const goodsDescription = (input.goodsDescription || "").trim();
  const dangerProblem = dangerousCargoIssue(input.dangerousCargo, input.imdgClass);
  if (dangerProblem) throw new OfficeError(dangerProblem);
  const dangerous = input.dangerousCargo === "yes";
  if (!input.consigneeName.trim()) throw new OfficeError("Consignee name is required");
  if (!input.dateReceived) throw new OfficeError("Date received is required");
  if (!input.eta) throw new OfficeError("ETA date is required");
  const clientProblem = clientIssues(input.client || "", input.clientOther || "");
  if (clientProblem.length) throw new OfficeError(clientProblem[0]);
  const numbers = (await prisma.billOfLading.findMany({ select: { blNumber: true, id: true } })).filter((row) => row.id !== existingId).map((row) => row.blNumber);
  if (duplicateBl(numbers, blNumber)) throw new OfficeError("This BL number already exists", 409);

  let containers = input.containers.map((line) => ({
    size: (line.size || "40FT").toUpperCase(),
    number: line.number.trim().toUpperCase(),
    kind: normalizeContainerKind(line.kind),
    dischargeDate: line.dischargeDate || "",
  }));
  if (containers.some((line) => line.kind === "REEFER" && !(line.dischargeDate || input.gateInDate))) {
    throw new OfficeError("Discharge date is required for a reefer");
  }
  if (input.cargoType === "CONTAINERIZED") {
    if (containers.length === 0) throw new OfficeError("Enter the container count and size");
    if (containers.some((line) => !line.number)) throw new OfficeError("Every container needs its container number");
    const unique = new Set(containers.map((line) => line.number));
    if (unique.size !== containers.length) throw new OfficeError("Container numbers on this BL must be different");
  } else {
    containers = [];
    if (input.weightKg == null || input.cbm == null) throw new OfficeError("Loose cargo needs weight (KGS) and total CBM");
  }

  const clientId = await houseClientId();
  const consignee = await consigneeId(input.consigneeName);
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
    gateInDate: day(input.gateInDate),
    arrivalDate: day(input.gateInDate),
    looseWeightKg: input.cargoType === "LOOSE" ? input.weightKg : null,
    looseCbm: input.cargoType === "LOOSE" ? input.cbm : null,
    officeClient: input.client.trim().toUpperCase(),
    officeClientOther: input.client.trim().toUpperCase() === "OTHER" ? (input.clientOther || "").trim() : null,
    stage: input.gateInDate ? ("ARRIVAL" as const) : ("DOCUMENTS" as const),
  };
  const warnings = containers.map((line) => isoContainerWarning(line.number)).filter((warning): warning is string => Boolean(warning));

  if (existingId) {
    const previous = await prisma.billOfLading.findUnique({
      where: { id: existingId },
      select: { goodsDescription: true, dangerousCargo: true, imdgClass: true, unNumber: true },
    });
    const actor = actorId ? await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }) : null;
    const dangerChanged = !previous || previous.dangerousCargo !== dangerous || (previous.imdgClass || "") !== (data.imdgClass || "") || (previous.unNumber || "") !== (data.unNumber || "");
    const confirmedAt = new Date();
    await prisma.container.deleteMany({ where: { blId: existingId } });
    await prisma.billOfLading.update({
      where: { id: existingId },
      data: {
        ...data,
        containers: { create: containers.map((line) => ({ number: line.number, size: line.size, containerType: line.kind, dischargeDate: day(line.dischargeDate || input.gateInDate) })) },
        ...(dangerChanged ? { dangerousConfirmedBy: actor?.name || "Updates", dangerousConfirmedAt: confirmedAt } : {}),
      },
    });
    const goodsNote = (previous?.goodsDescription || "").trim() === goodsDescription
      ? ""
      : ` Description of Goods: ${(previous?.goodsDescription || "").trim() || "Not set"} -> ${goodsDescription}.`;
    const dangerNote = dangerChanged ? ` Dangerous cargo confirmed by ${actor?.name || "Updates"}, ${confirmedAt.toISOString().slice(0, 10)}: ${dangerous ? `Yes, Class ${data.imdgClass}` : "No"}.` : "";
    await writeAudit({
      userId: actorId,
      action: "UPDATE",
      entity: "BillOfLading",
      entityId: existingId,
      blId: existingId,
      module: "CLEARING",
      summary: `Updated ${blNumber}.${goodsNote}${dangerNote}${input.gateInDate ? " Gate in sends it to Delivery Order" : ""}`,
      before: { goodsDescription: previous?.goodsDescription ?? null, dangerousCargo: previous?.dangerousCargo ?? null },
      after: { goodsDescription, dangerousCargo: dangerous, imdgClass: data.imdgClass },
    });
    return { id: existingId, warnings };
  }
  const created = await prisma.billOfLading.create({
    data: {
      ...data,
      demo: input.demo ?? false,
      containers: { create: containers.map((line) => ({ number: line.number, size: line.size, containerType: line.kind, dischargeDate: day(line.dischargeDate || input.gateInDate) })) },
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
    summary: `Created ${blNumber}. Dangerous cargo confirmed by ${created.dangerousConfirmedBy || "Updates"}, ${(created.dangerousConfirmedAt ?? new Date()).toISOString().slice(0, 10)}: ${dangerous ? `Yes, Class ${data.imdgClass}` : "No"}.${input.gateInDate ? " Gate in sends it to Delivery Order" : ""}`,
  });
  return { id: created.id, warnings };
}

export async function saveAccounting(blId: string, raw: Record<string, unknown>) {
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId } });
  if (!bl?.gateInDate) throw new OfficeError("Only a discharged BL can be costed", 404);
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
