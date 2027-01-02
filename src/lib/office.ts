/**
 * Office flow: Updates → Delivery Order → Empty Return (containerised only) → Statements.
 * Add a column by extending the lists below — the forms, lists and exports read them.
 */
import { addDays, daysBetween, isoDate, nairobiDateTimeLocal, nairobiToday } from "./dates";

export const CLIENTS = ["KAISH", "SMART", "ORIENT", "SUMMER", "ROBERT", "BASHIR", "OTHER"] as const;
export const STATEMENT_CLIENTS = ["KAISH", "ORIENT", "SUMMER", "ROBERT", "BASHIR", "SMART"] as const;
export const ENTRY_STATIONS = ["FOCUS", "CNT", "MCT"] as const;
export const STORAGE_FREE_DAYS = 5;
export type OfficeClient = (typeof CLIENTS)[number];

export const UPDATE_FIELDS = [
  { key: "dateReceived", label: "Date received", kind: "date" },
  { key: "consigneeName", label: "Consignee name", kind: "text" },
  { key: "blNumber", label: "BL number", kind: "text" },
  { key: "cargoType", label: "Cargo type", kind: "choice", options: ["CONTAINERIZED", "LOOSE CARGO"] },
  { key: "eta", label: "ETA date", kind: "date" },
  { key: "gateInDate", label: "Gate In date", kind: "date" },
  { key: "client", label: "CLIENT", kind: "choice", options: [...CLIENTS] },
] as const;

export const CONTAINER_SIZES = ["20FT", "40FT"] as const;
export type ContainerSize = (typeof CONTAINER_SIZES)[number];

export const ACCOUNTING_FIELDS = [
  { key: "portCfs", label: "PORT/CFS CHARGES", currency: false, requiredWhenLoose: true, requiresAttachment: true },
  { key: "shipping", label: "SHIPPING CHARGES", currency: true, requiredWhenLoose: false, requiresAttachment: true },
  { key: "kraFacilitation", label: "KRA FACILITATIONS", currency: false, requiredWhenLoose: false, requiresAttachment: false },
  { key: "operations", label: "OPERATIONS", currency: false, requiredWhenLoose: false, requiresAttachment: false },
  { key: "transportation", label: "TRANSPORTATION", currency: false, requiredWhenLoose: false, requiresAttachment: false },
] as const;

export type AccountingFieldKey = (typeof ACCOUNTING_FIELDS)[number]["key"];

export type InvoiceFile = {
  id: string;
  fieldKey: string;
  fileName: string;
  version: number;
  uploadedBy: string;
  uploadedAt: string;
  superseded: boolean;
  missingNote?: string | null;
};

/** Slot key for a charge invoice. Later fields opt in with requiresAttachment. */
export function invoiceSlot(fieldKey: string): string {
  return `invoice:${fieldKey}`;
}

export function doInvoiceSlot(paymentId?: string): string {
  return paymentId ? `doinvoice:${paymentId}` : "doinvoice:shipping";
}

export const GUARANTEE_SLOT = "doguarantee";
export const POP_SLOT = "do:pop";

export function extraPopSlot(paymentId: string): string {
  return `do:pop:${paymentId}`;
}

/** An approved extra charge that has not been paid and has not been voided. */
export function unpaidApprovedExtra(payment: { kind: string; status: string; paidAmount?: { toString(): string } | number | null }): boolean {
  return payment.kind === "EXTRA" && payment.status === "APPROVED" && payment.paidAmount == null;
}

/** Approved extras count once on a statement, paid or not. Voided ones do not count. */
export function statementExtra(payment: { kind: string; status: string }): boolean {
  return payment.kind === "EXTRA" && payment.status === "APPROVED";
}

/** The Approved Payments list keeps a file whose extra charge is still unpaid, even after the delivery order is issued. */
export function showsOnApprovedPayments(input: { awaitingPay: boolean; issued: boolean; unpaidExtras: number }): boolean {
  return (input.awaitingPay && !input.issued) || input.unpaidExtras > 0;
}

/** A paid charge with its own proof of payment. A voided charge never stays on Processed Payments. */
export function showsInProcessedPayments(input: { status: string; kind: string; paidAmount: number | null; popAttached: boolean; shippingPaid: boolean }): boolean {
  if (input.status === "VOID" || !input.popAttached) return false;
  if (input.kind === "EXTRA") return input.paidAmount != null;
  if (input.kind === "DO") return input.shippingPaid || input.paidAmount != null;
  return input.paidAmount != null;
}

export function eirSlot(containerId: string): string {
  return `returneir:${containerId}`;
}

export const DEFAULT_USD_TO_KSH = 135;

export type CargoChoice = "CONTAINERIZED" | "LOOSE";

export type ContainerKind = "GENERAL" | "HIGH_CUBE" | "REEFER" | "OPEN_TOP" | "FLAT_RACK" | "TANK";

export const CONTAINER_KINDS: { key: ContainerKind; label: string; freeDays: number }[] = [
  { key: "GENERAL", label: "General", freeDays: 5 },
  { key: "HIGH_CUBE", label: "High Cube", freeDays: 5 },
  { key: "REEFER", label: "Reefer", freeDays: 0 },
  { key: "OPEN_TOP", label: "Open Top", freeDays: 0 },
  { key: "FLAT_RACK", label: "Flat Rack", freeDays: 0 },
  { key: "TANK", label: "Tank", freeDays: 0 },
];

export const NO_FREE_STORAGE_WARNING = "No free storage days at port. Storage starts from discharge.";

const STORAGE_RISK: ContainerKind[] = ["REEFER", "OPEN_TOP", "FLAT_RACK", "TANK"];

export const FREE_DAYS_BY_CONTAINER_TYPE: Record<string, number> = Object.fromEntries(
  CONTAINER_KINDS.map((kind) => [kind.key, kind.freeDays]),
);

export const IMDG_CLASSES = [
  { code: "1", name: "Explosives" },
  { code: "2", name: "Gases" },
  { code: "3", name: "Flammable liquids" },
  { code: "4", name: "Flammable solids" },
  { code: "5", name: "Oxidizers and organic peroxides" },
  { code: "6", name: "Toxic and infectious substances" },
  { code: "7", name: "Radioactive material" },
  { code: "8", name: "Corrosives" },
  { code: "9", name: "Miscellaneous dangerous substances" },
] as const;

export type ContainerLine = { size: string; number: string; kind?: ContainerKind | "" };

/** A chosen container type. Blank and unknown values are not treated as General. */
export function parseContainerKind(value: string | null | undefined): ContainerKind | null {
  const key = (value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!key) return null;
  if (key === "GP" || key === "GENERAL") return "GENERAL";
  if (key === "HC" || key === "HIGH_CUBE") return "HIGH_CUBE";
  if (key === "RF" || key === "REEFER") return "REEFER";
  if (key === "OT" || key === "OPEN_TOP" || key === "OPENTOP") return "OPEN_TOP";
  if (key === "FR" || key === "FLAT" || key === "FLAT_RACK") return "FLAT_RACK";
  if (key === "TK" || key === "TANK") return "TANK";
  return CONTAINER_KINDS.some((kind) => kind.key === key) ? (key as ContainerKind) : null;
}

export function containerTypeIssue(value: string | null | undefined): string | null {
  return parseContainerKind(value) ? null : "Select a container type.";
}

/** A new container must have a type. An old container that was stored without one can stay blank, and a saved type cannot be cleared. */
export const CONTAINER_WEIGHT_REQUIRED = "Weight (KG) is required for every container";

/** Every containerized Updates row needs a positive weight in kg. */
export function containerWeightIssue(value: unknown, required: boolean): string | null {
  const text = String(value ?? "").trim();
  if (!text) return required ? CONTAINER_WEIGHT_REQUIRED : null;
  const kg = Number(text);
  if (!Number.isFinite(kg) || kg <= 0) return "Container weight must be a positive number of kg";
  return null;
}

export function blankContainerTypeBlocks(submitted: string | null | undefined, stored: string | null | undefined | "new"): boolean {
  if (!containerTypeIssue(submitted)) return false;
  if (stored === "new") return true;
  return !containerTypeIssue(stored);
}

export function isStorageRiskKind(value: string | null | undefined): boolean {
  const key = parseContainerKind(value);
  return key != null && STORAGE_RISK.includes(key);
}

export function normalizeContainerKind(value: string | null | undefined): ContainerKind {
  const key = (value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (key === "GP" || key === "GENERAL" || key === "") return "GENERAL";
  if (key === "HC" || key === "HIGH_CUBE") return "HIGH_CUBE";
  if (key === "RF" || key === "REEFER") return "REEFER";
  if (key === "OT" || key === "OPEN_TOP") return "OPEN_TOP";
  if (key === "FR" || key === "FLAT_RACK") return "FLAT_RACK";
  if (key === "TK" || key === "TANK") return "TANK";
  return CONTAINER_KINDS.some((kind) => kind.key === key) ? (key as ContainerKind) : "GENERAL";
}

export function containerKindLabel(value: string | null | undefined): string {
  const key = normalizeContainerKind(value);
  return CONTAINER_KINDS.find((kind) => kind.key === key)?.label ?? "General";
}

export function freeDaysForTypes(types: (string | null | undefined)[], dangerous?: boolean | null): number {
  if (dangerous === true || types.some((type) => isStorageRiskKind(type))) return 0;
  if (!types.length) return STORAGE_FREE_DAYS;
  return Math.min(...types.map((type) => FREE_DAYS_BY_CONTAINER_TYPE[normalizeContainerKind(type)] ?? STORAGE_FREE_DAYS));
}

export function storageHoldLabel(input: { dangerous?: boolean | null; openTop?: boolean; types?: (string | null | undefined)[] }): string | null {
  const parts: string[] = [];
  if (input.dangerous === true) parts.push("No free days - Dangerous");
  const labels = (input.types || [])
    .map((type) => parseContainerKind(type))
    .filter((kind): kind is ContainerKind => kind != null && STORAGE_RISK.includes(kind))
    .map((kind) => CONTAINER_KINDS.find((item) => item.key === kind)?.label || kind);
  if (input.openTop && !labels.includes("Open Top")) labels.push("Open Top");
  for (const label of [...new Set(labels)]) parts.push(`No free days - ${label}`);
  return parts.length ? parts.join(" · ") : null;
}

export function reeferPlugDays(discharge: string | null | undefined, today: string): number | null {
  if (!discharge) return null;
  return Math.max(0, daysBetween(discharge, today));
}

/** Daily reefer alert starts the day after discharge (day 1). */
export function reeferAlertDue(days: number | null): boolean {
  return days != null && days >= 1;
}

export function plugLabel(days: number | null, discharge: string | null | undefined, rateUsd: number | null | undefined): string | null {
  if (days == null || !discharge) return null;
  const base = `Plugged: ${days} day${days === 1 ? "" : "s"} since ${discharge}`;
  if (rateUsd != null && rateUsd > 0) return `${base} · USD ${rateUsd}/day`;
  return base;
}

export function hasOpenTop(types: (string | null | undefined)[]): boolean {
  return types.some((type) => normalizeContainerKind(type) === "OPEN_TOP");
}

export function dangerousCargoIssue(choice: string | null | undefined, imdg: string | null | undefined): string | null {
  if (choice !== "yes" && choice !== "no") return "Dangerous cargo must be Yes or No";
  if (choice === "yes" && !IMDG_CLASSES.some((item) => item.code === (imdg || "").trim())) return "IMDG class is required when the cargo is dangerous";
  return null;
}

export function dangerousTag(dangerous: boolean | null | undefined, imdg: string | null | undefined): string | null {
  if (dangerous === true) return `DANGEROUS (Class ${imdg || "?"})`;
  if (dangerous == null) return "Dangerous: not confirmed";
  return null;
}

export function buildContainerLines(count: number, size: ContainerSize, kind: ContainerKind | "" = ""): ContainerLine[] {
  const n = Math.max(0, Math.floor(count));
  return Array.from({ length: n }, () => ({ size, number: "", kind }));
}

export function normalizeContainerSize(size: string | null | undefined, kind?: string | null): string {
  const raw = (size || "").toUpperCase().replace(/['′`\s_-]/g, "");
  const type = (kind || "").toUpperCase().replace(/[\s_-]+/g, "");
  const highCube = /HC|HQ|HIGHCUBE/.test(raw) || type === "HIGHCUBE" || type === "HC" || type === "HQ";
  if (!raw) return highCube ? "40HC" : "";
  if (raw.startsWith("20") || raw.includes("20FT") || raw === "20") return highCube ? "20HC" : "20FT";
  if (raw.startsWith("40") || raw.includes("40FT") || raw === "40") return highCube ? "40HC" : "40FT";
  return raw;
}

export function containerSummary(lines: { size?: string | null; kind?: string | null; containerType?: string | null }[] | null | undefined): string {
  if (!lines?.length) return "";
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const line of lines) {
    const size = normalizeContainerSize(line.size, line.kind || line.containerType);
    if (!size) {
      unknown += 1;
      continue;
    }
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  if (counts.size === 0) return `${lines.length} CONT`;
  const parts = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([size, n]) => `${n}X${size}`);
  if (unknown) parts.push(`${unknown} CONT`);
  return parts.join(" + ");
}

/** BL number with the container count and size, e.g. `12345678 6X40FT`. */
export function blWithContainers(
  blNumber: string,
  lines: { size?: string | null; kind?: string | null; containerType?: string | null }[] | null | undefined,
): string {
  const badge = containerSummary(lines || []);
  return badge ? `${blNumber} ${badge}` : blNumber;
}

const ISO_CONTAINER = /^[A-Z]{4}\d{7}$/;

/** Warning only. An empty number is not an ISO problem (the form asks for it separately). */
export function isoContainerWarning(value: string): string | null {
  const text = value.trim().toUpperCase();
  if (!text) return null;
  if (ISO_CONTAINER.test(text)) return null;
  return "Container numbers are usually 4 letters and 7 digits. You can still save this.";
}

export const FINAL_DESTINATION_TOWNS = ["ATHI RIVER", "NAIROBI", "MOMBASA", "KISUMU", "ELDORET", "NAKURU", "THIKA", "KAMPALA"] as const;

export const DESTINATION_NOT_LISTED = "Ask Admin to add Destination City/Town to the Transport Module";
export const DESTINATION_REQUIRED = "Final Destination Town is required — choose a city from Transport";

export function destinationKey(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Exact Transport-list match, ignoring case and extra spaces. */
export function listedDestination(value: string | null | undefined, towns: string[]): string | null {
  const key = destinationKey(value);
  if (!key) return null;
  return towns.find((town) => destinationKey(town) === key) ?? null;
}

export function destinationChoices(query: string, towns: string[]): string[] {
  const key = destinationKey(query);
  const rows = [...towns].sort((a, b) => a.localeCompare(b));
  if (!key) return rows;
  return rows.filter((town) => destinationKey(town).includes(key));
}

/** New or changed destinations must be on the Admin Transport list. An unchanged legacy town stays. */
export function destinationChoiceIssue(value: string | null | undefined, towns: string[], previous?: string | null): string | null {
  if (!normalizeTown(value)) return DESTINATION_REQUIRED;
  if (previous && destinationKey(previous) === destinationKey(value)) return null;
  if (listedDestination(value, towns)) return null;
  return DESTINATION_NOT_LISTED;
}

export function normalizeTown(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

/** Show the Updates-team Final Destination Town. Blank stays blank — never invent a town. */
export function destinationLabel(value: string | null | undefined): string {
  return normalizeTown(value) || "—";
}

export function finalDestinationIssue(value: string | null | undefined): string | null {
  if (!normalizeTown(value)) return DESTINATION_REQUIRED;
  return null;
}

/** Containers used for the statement rate. A BL with none recorded counts as 1 so the total stays a number. */
export function statementContainerCount(recorded: number | null | undefined): number {
  const count = Number(recorded);
  if (!Number.isFinite(count) || count <= 0) return 1;
  return Math.floor(count);
}

export function transportTotal(rate: number, recordedCount: number | null | undefined): number {
  const amount = Number.isFinite(rate) ? rate : 0;
  return Math.round(amount * statementContainerCount(recordedCount) * 100) / 100;
}

export function transportRateFromTotal(total: number, recordedCount: number | null | undefined, storedRate?: number | null): number {
  if (storedRate != null && Number.isFinite(Number(storedRate))) return Math.round(Number(storedRate) * 100) / 100;
  const count = statementContainerCount(recordedCount);
  const amount = Number.isFinite(total) ? total : 0;
  return Math.round((amount / count) * 100) / 100;
}

export function statementDestination(town: string | null | undefined, saved: string | null | undefined): string {
  return normalizeTown(town) || normalizeTown(saved) || "NAIROBI";
}

export function goodsDescriptionIssue(value: string | null | undefined): string | null {
  const text = (value || "").trim();
  if (!text) return "Description of Goods is required";
  if (text.length > 300) return "Description of Goods must be 300 characters or less";
  return null;
}

export function goodsLabel(value: string | null | undefined): string {
  const text = (value || "").trim();
  return text || "Not set";
}

/** Letters and digits only, so "ELONG." and "elong" compare as the same name. */
export function blNameKey(value: string | null | undefined): string {
  return (value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export type BlNumberFlag = { tone: "red" | "amber"; label: string; text: string };

/** A saved BL that is a name, has no digits, is too short, or has characters a bill of lading does not use. */
export function blNumberFlag(bl: string | null | undefined, consignee?: string | null, client?: string | null, clientOther?: string | null): BlNumberFlag | null {
  const text = (bl || "").trim();
  if (!text) return { tone: "red", label: "Check BL", text: "BL number is missing" };
  const key = blNameKey(text);
  if (consignee && key && blNameKey(consignee) === key) return { tone: "red", label: "Check BL", text: "BL looks invalid — matches consignee" };
  const clientName = (client || "").trim().toUpperCase() === "OTHER" ? clientOther : client;
  if (clientName && key && blNameKey(clientName) === key) return { tone: "red", label: "Check BL", text: "BL looks invalid — matches client" };
  if (!/\d/.test(text)) return { tone: "amber", label: "Check BL", text: "BL missing digits" };
  if (text.length < 5 || !/^[A-Za-z0-9][A-Za-z0-9/-]*$/.test(text)) return { tone: "amber", label: "Check BL", text: "BL looks invalid" };
  return null;
}

export function blNumberIssue(bl: string | null | undefined, consignee?: string | null, client?: string | null, clientOther?: string | null): string | null {
  const flag = blNumberFlag(bl, consignee, client, clientOther);
  if (!flag) return null;
  if (!(bl || "").trim()) return "BL number is required";
  if (flag.text.includes("matches")) return "BL number cannot be the same as the consignee or client name";
  return "Enter a valid Bill of Lading number (must include numbers, at least 5 characters)";
}

export function duplicateBl(existing: string[], candidate: string, ignore?: string): boolean {
  const norm = candidate.trim().toLowerCase();
  if (!norm) return false;
  const skip = ignore?.trim().toLowerCase();
  return existing.some((bl) => {
    const value = bl.trim().toLowerCase();
    return value === norm && value !== skip;
  });
}

export function isDischarged(gateInDate: string | null | undefined): boolean {
  return Boolean(gateInDate && gateInDate.trim());
}

export type FilePhase = "awaiting" | "discharged" | "gated-in";

/** Awaiting discharge has neither date. Discharge comes before per-container gate-in. */
export function filePhase(input: { dischargeDate?: string | null; gateInDate?: string | null }): FilePhase {
  if (input.gateInDate && input.gateInDate.trim()) return "gated-in";
  if (input.dischargeDate && input.dischargeDate.trim()) return "discharged";
  return "awaiting";
}

export const CLEARANCE_STATIONS = ["CNT/PORT CLEARANCE", "MCT", "FOCUS", "AUT", "LPC"] as const;
export const DEFAULT_CLEARANCE_STATION = "CNT/PORT CLEARANCE";

export type UpdatesListTab = "all" | "vessel" | "discharge" | "gate" | "registered";

/** Days before the ETA when a file leaves Awaiting Vessel and joins Awaiting Discharge. */
export const AWAITING_DISCHARGE_LEAD_DAYS = 5;

export const AUTO_MOVED_DISCHARGE_ALERT = "Auto-moved by system (ETA + 2d) — record actual discharge date";

/** True when Discharged/Gate In is only because ETA is at least 2 days ago and no discharge date is saved. */
export function isAutoMovedToDischarged(input: {
  entryNumber?: string | null;
  eta?: string | null;
  dischargeDate?: string | null;
  today: string;
}): boolean {
  if ((input.entryNumber || "").trim()) return false;
  if ((input.dischargeDate || "").trim()) return false;
  const eta = (input.eta || "").slice(0, 10);
  if (!eta) return false;
  return eta <= addDays(input.today.slice(0, 10), -2);
}

/** One Updates list only. Entry number wins. At least one container discharge date is Discharged/Gate In. An ETA more than 5 days away is Awaiting Vessel. ETA + 2 days with no discharge date moves to Discharged/Gate In. Otherwise an ETA within 5 days is Awaiting Discharge. Anything still unclassified stays on All files. */
export function updatesStage(input: {
  entryNumber?: string | null;
  eta?: string | null;
  dischargeDate?: string | null;
  gateInDate?: string | null;
  today: string;
}): UpdatesListTab {
  if ((input.entryNumber || "").trim()) return "registered";
  if ((input.dischargeDate || "").trim()) return "gate";
  const eta = (input.eta || "").slice(0, 10);
  const today = input.today.slice(0, 10);
  if (!eta) return "all";
  if (eta > addDays(today, AWAITING_DISCHARGE_LEAD_DAYS)) return "vessel";
  if (isAutoMovedToDischarged({ entryNumber: input.entryNumber, eta, dischargeDate: input.dischargeDate, today })) return "gate";
  return "discharge";
}

export function clearanceIssues(station: string, other: string): string[] {
  const key = station.trim();
  if (key !== "OTHER" && !CLEARANCE_STATIONS.includes(key as (typeof CLEARANCE_STATIONS)[number])) return ["Choose a station of clearance"];
  if (key === "OTHER" && !other.trim()) return ["Type the station name when Other is picked"];
  return [];
}

export function clearanceLabel(station?: string | null, other?: string | null): string {
  if ((station || "").trim() === "OTHER") return (other || "").trim() || "Other";
  return (station || "").trim() || DEFAULT_CLEARANCE_STATION;
}

/** Map an entry-registration station onto the file's station of clearance. */
export function clearanceStationFromEntry(entryStation?: string | null): { station: string; other: string } | null {
  const raw = (entryStation || "").trim();
  if (!raw) return null;
  const key = raw.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  if (["CNT", "PORT", "CNTPORT", "PORTCNT", "CNTPORTCLEARANCE", "PORTCNTCLEARANCE", "PORTCLEARANCE", "CNTCLEARANCE"].includes(key)) {
    return { station: "CNT/PORT CLEARANCE", other: "" };
  }
  if (key === "FOCUS" || key === "FOC") return { station: "FOCUS", other: "" };
  if (key === "MCT") return { station: "MCT", other: "" };
  if (CLEARANCE_STATIONS.includes(raw as (typeof CLEARANCE_STATIONS)[number])) return { station: raw, other: "" };
  return { station: "OTHER", other: raw };
}

export function entryLocksClearance(input: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryNumber?: string | null;
  entryStation?: string | null;
}): boolean {
  const registered = input.entryStatus === "REGISTERED" && Boolean((input.officeEntryNumber || input.entryNumber || "").trim());
  return registered && Boolean(clearanceStationFromEntry(input.entryStation));
}

/** Registered entry station is the final station of clearance. A blank entry station keeps the file station. */
export function effectiveClearance(input: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryNumber?: string | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
}): { station: string; other: string } {
  if (entryLocksClearance(input)) {
    return clearanceStationFromEntry(input.entryStation)!;
  }
  return {
    station: (input.clearanceStation || "").trim() || DEFAULT_CLEARANCE_STATION,
    other: (input.clearanceStationOther || "").trim(),
  };
}

export function pendingEntryHeading(station?: string | null, other?: string | null): string {
  return `PENDING ENTRY ${clearanceLabel(station, other)}`;
}

/** Days since discharge starts on the earliest container discharge date. A missing date is not today and not the gate-in. */
export function dischargeCountIssue(status: string | null | undefined, howMany: number | null | undefined, dates: (string | null | undefined)[]): string | null {
  const dated = dates.filter((date) => (date || "").trim()).length;
  const total = dates.length;
  if ((status || "NONE_DISCHARGED") !== "DISCHARGED") {
    if (dated > 0) return "Container discharge dates must be blank when the status is NONE DISCHARGED.";
    return null;
  }
  if (total < 1) return "Add the containers before marking the file discharged.";
  if (howMany == null || !Number.isInteger(howMany) || howMany < 1) return "How many discharged is required.";
  if (howMany > total) return `How many discharged cannot be more than the ${total} container${total === 1 ? "" : "s"} on this BL.`;
  if (dated !== howMany) return `You said ${howMany} discharged but filled ${dated} container dates.`;
  return null;
}

/** The date a file started waiting: discharge if it is set, otherwise gate-in. Days since discharge passes the earliest container discharge date and no gate-in. */
export function waitStart(discharge?: string | null, gate?: string | null): string | null {
  const value = (discharge || "").trim() || (gate || "").trim();
  return value ? value.slice(0, 10) : null;
}

/** Calendar days from start to end. 1 Dec to 11 Dec is 10. */
export function daysWaited(start?: string | null, end?: string | null): number | null {
  if (!start?.trim() || !end?.trim()) return null;
  return daysBetween(start.slice(0, 10), end.slice(0, 10));
}

export function daysWaitedTone(days: number | null): "amber" | "red" | null {
  if (days == null || days < 3) return null;
  return days >= 5 ? "red" : "amber";
}

export function phaseLabel(phase: FilePhase): string {
  if (phase === "gated-in") return "Gated in";
  if (phase === "discharged") return "Discharged";
  return "Awaiting discharge";
}

export function earliestDate(dates: (string | null | undefined)[]): string | null {
  const present = dates.map((date) => date?.slice(0, 10) || "").filter(Boolean).sort();
  return present[0] || null;
}

/** Carrier prefixes that identify one shipping line. Ambiguous prefixes are omitted. */
const BL_PREFIX_LINE: Record<string, string> = {
  OOLU: "OOCL",
  COSU: "COSCO",
  ONEY: "ONE",
  MSCU: "MSC",
  MEDU: "MSC",
  MSKU: "Maersk",
  MAEU: "Maersk",
  MRKU: "Maersk",
  HLCU: "Hapag-Lloyd",
  CMDU: "CMA CGM",
  EGLV: "Evergreen",
  YMLU: "Yang Ming",
  ZIMU: "ZIM",
  HDMU: "HMM",
};

/** A shipping line suggested by the BL prefix. Null when the prefix is missing or ambiguous. */
export function shippingLineFromBl(blNumber: string | null | undefined): string | null {
  const prefix = (blNumber || "").trim().toUpperCase().match(/^[A-Z]{4}/)?.[0];
  return prefix ? BL_PREFIX_LINE[prefix] || null : null;
}

/** 2 days before ETA, on ETA day, then daily after ETA until the file is discharged. */
export function etaAlert(eta: string | null | undefined, dischargeDate: string | null | undefined, today: string): "in-2-days" | "today" | "passed" | null {
  if (!eta || (dischargeDate && dischargeDate.trim())) return null;
  const days = daysBetween(today.slice(0, 10), eta.slice(0, 10));
  if (days === 2) return "in-2-days";
  if (days === 0) return "today";
  if (days < 0) return "passed";
  return null;
}

export function fieldChanges(before: Record<string, string>, after: Record<string, string>): string[] {
  return Object.keys(after)
    .filter((key) => (before[key] || "") !== (after[key] || ""))
    .map((key) => `${key}: ${before[key] || "blank"} -> ${after[key] || "blank"}`);
}

/** ETA today or earlier, and the file is not yet discharged. */
export function isPriority(eta: string | null | undefined, dischargeDate: string | null | undefined, today: string): boolean {
  if (dischargeDate && dischargeDate.trim()) return false;
  if (!eta) return false;
  return eta.slice(0, 10) <= today.slice(0, 10);
}

export function sortAwaiting<T extends { eta: string | null; priority: boolean; blNumber: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority ? -1 : 1;
    const eta = (a.eta ?? "9999-99-99").localeCompare(b.eta ?? "9999-99-99");
    if (eta !== 0) return eta;
    return a.blNumber.localeCompare(b.blNumber);
  });
}

export function amountOrZero(value: unknown): number {
  if (value == null) return 0;
  const text = String(value).trim().replace(/,/g, "");
  if (!text) return 0;
  const number = Number(text);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100) / 100;
}

export type MoneyCurrency = "KSH" | "USD";

export type AccountingDraft = {
  cargoType: CargoChoice;
  portCfs: number;
  shippingAmount: number;
  shippingCurrency: MoneyCurrency;
  kraFacilitation: number;
  operations: number;
  transportation: number;
  transportPerContainer?: number | null;
  containerCount?: number | null;
  transportLabel?: string | null;
  transportBlock?: string | null;
  destination: string;
  extraTransport: number;
  other: { description: string; amount: number }[];
  fxRate?: number;
};

export function isNairobi(destination: string): boolean {
  return destination.trim().toUpperCase() === "NAIROBI";
}

export function toKsh(amount: number, currency: MoneyCurrency, fxRate = DEFAULT_USD_TO_KSH): number {
  const rate = fxRate > 0 ? fxRate : DEFAULT_USD_TO_KSH;
  const value = currency === "USD" ? amount * rate : amount;
  return Math.round(value * 100) / 100;
}

export function sideBySide(amount: number, currency: MoneyCurrency, fxRate = DEFAULT_USD_TO_KSH): string {
  const rate = fxRate > 0 ? fxRate : DEFAULT_USD_TO_KSH;
  const usd = currency === "USD" ? amount : amount / rate;
  const ksh = currency === "USD" ? amount * rate : amount;
  const fmt = (value: number) => (Math.round(value * 100) / 100).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `USD ${fmt(usd)} · KSh ${fmt(ksh)}`;
}

export type AccountingLine = {
  key: string;
  label: string;
  currency: MoneyCurrency;
  original: number;
  ksh: number;
};

export function accountingBreakdown(draft: AccountingDraft): { lines: AccountingLine[]; totalKsh: number; shippingKsh: number } {
  const rate = draft.fxRate && draft.fxRate > 0 ? draft.fxRate : DEFAULT_USD_TO_KSH;
  const shippingCurrency = draft.shippingCurrency === "USD" ? "USD" : "KSH";
  const fixed: AccountingLine[] = [
    { key: "portCfs", label: "PORT/CFS CHARGES", currency: "KSH", original: draft.portCfs, ksh: toKsh(draft.portCfs, "KSH", rate) },
    {
      key: "shipping",
      label: "SHIPPING CHARGES",
      currency: shippingCurrency,
      original: draft.shippingAmount,
      ksh: toKsh(draft.shippingAmount, shippingCurrency, rate),
    },
    { key: "kraFacilitation", label: "KRA FACILITATIONS", currency: "KSH", original: draft.kraFacilitation, ksh: toKsh(draft.kraFacilitation, "KSH", rate) },
    { key: "operations", label: "OPERATIONS", currency: "KSH", original: draft.operations, ksh: toKsh(draft.operations, "KSH", rate) },
    {
      key: "transportation",
      label: draft.transportLabel
        || (draft.transportPerContainer != null && draft.containerCount
        ? `TRANSPORTATION (${draft.containerCount} × KSH ${draft.transportPerContainer.toLocaleString("en-KE")} — ${normalizeTown(draft.destination) || "DESTINATION"})`
        : "TRANSPORTATION"),
      currency: "KSH",
      original: draft.transportation,
      ksh: toKsh(draft.transportation, "KSH", rate),
    },
  ];
  if (!isNairobi(draft.destination)) {
    fixed.push({
      key: "extraTransport",
      label: `EXTRA TRANSPORT (${draft.destination.trim() || "OTHER"})`,
      currency: "KSH",
      original: draft.extraTransport,
      ksh: toKsh(draft.extraTransport, "KSH", rate),
    });
  }
  const other = draft.other
    .filter((line) => line.description.trim() || line.amount !== 0)
    .map((line, index) => ({
      key: `other-${index}`,
      label: line.description.trim() || "OTHER CHARGES",
      currency: "KSH" as const,
      original: line.amount,
      ksh: toKsh(line.amount, "KSH", rate),
    }));
  const lines = [...fixed, ...other];
  const totalKsh = Math.round(lines.reduce((sum, line) => sum + line.ksh, 0) * 100) / 100;
  const shippingKsh = lines.find((line) => line.key === "shipping")?.ksh ?? 0;
  return { lines, totalKsh, shippingKsh };
}

export function fieldAmount(draft: AccountingDraft, key: string): number {
  if (key === "shipping") return draft.shippingAmount;
  if (key === "portCfs") return draft.portCfs;
  if (key === "kraFacilitation") return draft.kraFacilitation;
  if (key === "operations") return draft.operations;
  if (key === "transportation") return draft.transportation;
  return 0;
}

/** Amount greater than zero, and the field is flagged requiresAttachment, and no current invoice. */
export function missingInvoices(draft: AccountingDraft, attached: Record<string, boolean> = {}): { key: string; label: string }[] {
  return ACCOUNTING_FIELDS.filter((field) => field.requiresAttachment && fieldAmount(draft, field.key) > 0 && !attached[field.key]).map((field) => ({
    key: field.key,
    label: field.label,
  }));
}

export function accountingIssues(draft: AccountingDraft, attached: Record<string, boolean> = {}): string[] {
  const issues: string[] = [];
  if (draft.cargoType === "LOOSE" && !(draft.portCfs > 0)) {
    issues.push("PORT/CFS CHARGES are required for loose cargo");
  }
  if (!draft.destination.trim()) issues.push("Destination is required");
  if (!isNairobi(draft.destination) && !(draft.extraTransport > 0)) {
    issues.push("EXTRA TRANSPORT is required when the destination is not Nairobi");
  }
  for (const missing of missingInvoices(draft, attached)) {
    issues.push(`Invoice required for ${missing.label}`);
  }
  return issues;
}

export const UPDATE_EXPORT_COLUMNS = [
  "Date received",
  "Consignee",
  "Client",
  "BL number",
  "Description of Goods",
  "Cargo",
  "Containers / cargo",
  "ETA",
  "Vessel",
  "Voyage",
  "Shipping line",
  "Discharge",
  "Gate In",
  "Status",
  "Priority",
  "Station of Clearance",
  "Final Destination Town",
] as const;

export const ACCOUNTING_EXPORT_COLUMNS = [
  ...UPDATE_EXPORT_COLUMNS.filter((column) => column !== "Priority" && column !== "Station of Clearance"),
  "PORT/CFS CHARGES (KSH)",
  "SHIPPING CHARGES",
  "Shipping currency",
  "Shipping in KSH",
  "KRA FACILITATIONS (KSH)",
  "OPERATIONS (KSH)",
  "TRANSPORTATION (KSH)",
  "Destination",
  "EXTRA TRANSPORT (KSH)",
  "Other charges (KSH)",
  "TOTAL (KSH)",
] as const;

export function updatesExportHasMoney(columns: readonly string[]): boolean {
  return columns.some((column) => /ksh|usd|total|charges|transportation|operations/i.test(column));
}

export function etaInRange(eta: string | null | undefined, from?: string | null, to?: string | null): boolean {
  if (!eta) return false;
  const day = eta.slice(0, 10);
  if (from && day < from.slice(0, 10)) return false;
  if (to && day > to.slice(0, 10)) return false;
  return true;
}

export const SIGNUP_ROLES = [
  { key: "UPDATES", label: "Updates Team" },
  { key: "DELIVERY", label: "Delivery Order" },
  { key: "ACCOUNTANT", label: "Accounts Team" },
  { key: "EMPTY", label: "Empty Return Team" },
  { key: "OTHER", label: "Other" },
] as const;

export const EXTRA_CHARGE_TYPES = [
  { key: "DEMURRAGE", label: "Demurrage" },
  { key: "DETENTION", label: "Detention" },
  { key: "STORAGE", label: "Storage" },
  { key: "GUARANTEE_VALIDATION", label: "Guarantee Validation" },
  { key: "OTHER", label: "Other" },
] as const;

/** Ignore spaces, dashes and letter case so MEDU 123 and medu-123 are the same BL. */
export function normaliseBl(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "");
}

export function secondNormalPaymentBlock(input: { openOrPaid: boolean }): string | null {
  if (!input.openOrPaid) return null;
  return "This BL already has a payment request that is open or paid. A second normal request is not allowed. Use Additional charge for demurrage, detention, storage, or another extra.";
}

export function possibleDoublePayment(
  blNumber: string,
  selfId: string,
  others: { id: string; blNumber: string; openOrPaid: boolean }[],
): boolean {
  const key = normaliseBl(blNumber);
  if (!key) return false;
  return others.some((other) => other.id !== selfId && other.openOrPaid && normaliseBl(other.blNumber) === key);
}

export function amountMismatch(approved: number, paid: number): { mismatch: boolean; difference: number } {
  const difference = Math.round((paid - approved) * 100) / 100;
  return { mismatch: Math.abs(difference) > 0.004, difference };
}

export type DoListTab = "fresh" | "approval" | "approved" | "status" | "rejected";

/** Paid files stay on D.O Status until the DO is issued. Issued files leave that list. */
export function doRecordTab(input: { doPaid: boolean; issued: boolean }): "status" | "issued" | null {
  if (input.issued) return "issued";
  if (input.doPaid) return "status";
  return null;
}

/** Telex No leaves D.O Status. Unanswered telex stays until it is marked No. */
export function staysOnDoStatus(input: { doPaid: boolean; issued: boolean; telexConfirmed?: boolean | null }): boolean {
  return doRecordTab(input) === "status" && input.telexConfirmed !== false;
}

export function doShippingLineName(row: { shippingLine?: string | null; shippingDerived?: string | null }): string {
  return (row.shippingLine || row.shippingDerived || "").trim();
}

export function matchesDoShippingLine(row: { shippingLine?: string | null; shippingDerived?: string | null }, line: string): boolean {
  const wanted = line.trim().toLowerCase();
  if (!wanted || wanted === "all") return true;
  return doShippingLineName(row).toLowerCase() === wanted;
}

export function paidNotLodged(row: { doPaid: boolean; lodged: boolean }): boolean {
  return row.doPaid && !row.lodged;
}

/** Strictly more than 48 hours since lodging, and not yet issued. */
export function lodgedOverTwoDays(row: { lodged: boolean; issued: boolean; lodgedAt?: Date | string | null }, now = new Date()): boolean {
  if (!row.lodged || row.issued || !row.lodgedAt) return false;
  const at = row.lodgedAt instanceof Date ? row.lodgedAt.getTime() : Date.parse(String(row.lodgedAt));
  return Number.isFinite(at) && now.getTime() - at > 48 * 60 * 60 * 1000;
}

/** Strictly more than 5 calendar days from discharge to today. */
export function delayedOverFiveDays(dischargeDate: string | null | undefined, today: string): boolean {
  const days = daysWaited(dischargeDate, today);
  return days != null && days > 5;
}

/** Entry is registered and the D.O is not issued, whatever the payment or lodging stage. */
export function entryRegisteredAwaitingDo(row: { entryNumber?: string | null; issued?: boolean | null }): boolean {
  return Boolean((row.entryNumber || "").trim()) && row.issued !== true;
}

export type DoCurrentStatus = "D.O Lodged" | "D.O Lodged, No Telex" | "NOT LODGED" | "NOT LODGED, No Telex";

/**
 * Latest D.O lodging and telex state for a file still on D.O Status.
 * Lodged comes from DoRecord.lodged. Telex is released only when DoRecord.telexConfirmed is true.
 * Telex No or unanswered is "No Telex". A legacy lodged row stays "D.O Lodged, No Telex".
 */
export function doCurrentStatus(input: { lodged?: boolean | null; telexConfirmed?: boolean | null }): DoCurrentStatus {
  const telexYes = input.telexConfirmed === true;
  if (input.lodged) return telexYes ? "D.O Lodged" : "D.O Lodged, No Telex";
  return telexYes ? "NOT LODGED" : "NOT LODGED, No Telex";
}

/** Deposit is pending when Container deposit needed is Yes and the depositproof attachment is missing. */
export function depositPending(input: { depositNeeded?: boolean | null; hasDepositProof?: boolean | null }): boolean {
  return input.depositNeeded === true && !input.hasDepositProof;
}

export function doLodgedIssues(input: { lodged?: boolean; previouslyLodged?: boolean; telex?: TelexAnswer | null }): string[] {
  if (input.lodged && input.telex !== "yes" && !input.previouslyLodged) return ["DO Lodged stays off until telex is Yes."];
  return [];
}

export function doIssuedBlockers(input: { telex?: TelexAnswer | null; depositNeeded?: boolean; hasDepositProof?: boolean }): string[] {
  const issues: string[] = [];
  if (input.telex !== "yes") issues.push(input.telex === "no" ? "DO Issued cannot be saved while telex is No" : "DO Issued stays off until telex is Yes.");
  if (input.depositNeeded && !input.hasDepositProof) issues.push("DO Issued stays off until the container deposit attachment is uploaded.");
  return issues;
}

/** Match a delivery-order search against the client, the BL, a container number, or the destination. */
export function matchesUpdatesCargo(cargoType: string | null | undefined, filter: string | null | undefined): boolean {
  const wanted = (filter || "").trim().toUpperCase();
  if (!wanted || wanted === "ALL") return true;
  if (wanted === "LOOSE") return cargoType === "LOOSE";
  if (wanted === "CONTAINERIZED" || wanted === "CONTAINERISED") return cargoType === "CONTAINERIZED";
  return true;
}

export function matchesDoSearch(q: string, row: { blNumber: string; clientLabel: string; consigneeName?: string; destination?: string; containers?: { number: string }[] }): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [row.blNumber, row.clientLabel, row.consigneeName || "", row.destination || "", ...(row.containers || []).map((container) => container.number)].join(" ").toLowerCase();
  return hay.includes(needle);
}

/** One normal shipping payment moves Fresh → Pending Approval → Approved Payments → D.O Status. */
/** Only an explicit approve is an approval. Anything else, including a missing value, is not approved. */
export function paymentDecision(value: string | null | undefined): "approve" | "reject" | null {
  const text = (value || "").trim().toLowerCase();
  if (text === "approve") return "approve";
  if (text === "reject") return "reject";
  return null;
}

export function doFileStage(input: { status?: string | null; paid?: boolean }): DoListTab {
  if (input.status === "PENDING") return "approval";
  if (input.status === "REJECTED") return "rejected";
  if (input.status === "APPROVED" && input.paid) return "status";
  if (input.status === "APPROVED") return "approved";
  return "fresh";
}

export const SHIPPING_PAY_DAYS = 2;
export const EMPTY_FREE_DAYS = 7;
export const EXPIRY_SOON_DAYS = 2;

export function clientIssues(client: string, specify: string): string[] {
  const key = client.trim().toUpperCase();
  if (!CLIENTS.includes(key as OfficeClient)) return ["CLIENT is required"];
  if (key === "OTHER" && !specify.trim()) return ["Specify the client when OTHER is picked"];
  return [];
}

export function clientLabel(client: string | null | undefined, specify?: string | null): string {
  const key = (client || "").trim().toUpperCase();
  if (!key) return "";
  if (key === "OTHER") return specify?.trim() ? `OTHER: ${specify.trim()}` : "OTHER";
  return key;
}

export function signupIssues(role: string, specify: string): string[] {
  if (!SIGNUP_ROLES.some((item) => item.key === role)) return ["Choose a role"];
  if (role === "OTHER" && !specify.trim()) return ["Specify the role when Other is picked"];
  return [];
}

export function roleLabel(key: string): string {
  if (key === "OWNER") return "Admin";
  if (key === "CUSTOMS") return "Customs Desk";
  if (key === "TRANSPORT_CLERK") return "Transport Clerk";
  if (key === "CLIENT") return "Client";
  if (key === "PUMP_ATTENDANT") return "Pump Attendant";
  if (key === "SPARES_CLERK") return "Spares Clerk";
  if (key === "JOB_CARD_CLERK") return "Job card clerk";
  return SIGNUP_ROLES.find((item) => item.key === key)?.label ?? key;
}

/** Assigned roles only. A free-text signup note such as "Admin" is not part of the role. */
export function displayRoles(roleKeys: string[]): string {
  return roleKeys.map((key) => roleLabel(key)).filter(Boolean).join(", ");
}

/** Gate in sends the file to Delivery Order. Accounting waits for an approved DO payment. */
export function reachesDelivery(gateInDate: string | null | undefined): boolean {
  return isDischarged(gateInDate);
}

/** Pending DO. Entry registration is not required. A discharge date or any container gate-in is enough. */
export function showsOnDelivery(input: { gateInDate?: string | null; dischargeDate?: string | null; containerGateIn?: string | null }): boolean {
  return [input.gateInDate, input.dischargeDate, input.containerGateIn].some((value) => Boolean(value && value.trim()));
}

export function reachesStatement(doApproved: boolean): boolean {
  return doApproved;
}

export function reachesEmptyReturn(cargo: CargoChoice, doApproved: boolean): boolean {
  return cargo === "CONTAINERIZED" && doApproved;
}

export function shippingUrgent(gateInDate: string | null | undefined, today: string, approved: boolean): boolean {
  if (approved || !gateInDate) return false;
  return daysBetween(gateInDate, today) >= SHIPPING_PAY_DAYS;
}

/** Entry number saved and the delivery order is not yet marked paid. */
export function entryNeedsDo(input: { entryNumber?: string | null; doPaid?: boolean | null }): boolean {
  return Boolean((input.entryNumber || "").trim()) && !input.doPaid;
}

export function sortEntryFirst<T extends { entryAlert?: boolean }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(Boolean(b.entryAlert)) - Number(Boolean(a.entryAlert)));
}

export function sortByUrgency<T extends { urgent: boolean; gateInDate: string | null; blNumber: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    const gate = (a.gateInDate ?? "9999-99-99").localeCompare(b.gateInDate ?? "9999-99-99");
    if (gate !== 0) return gate;
    return a.blNumber.localeCompare(b.blNumber);
  });
}

export function payBlockers(amount: number, hasInvoice: boolean): string[] {
  const issues: string[] = [];
  if (!(amount > 0)) issues.push("Enter the charge amount");
  if (!hasInvoice) issues.push("Invoice required");
  return issues;
}

export const PLUGGING_SLOT = "invoice:plugging";

export function pluggingReminder(reefer: boolean, amount: number): string | null {
  if (!reefer || amount > 0) return null;
  return "Reefer plugging charge not recorded yet";
}

export function chargeLabel(kind: string, chargeType: string, description?: string | null): string {
  if (kind === "PLUGGING") return "Plugging charge";
  if (kind === "DO") return "DO payment";
  if (chargeType === "OTHER") return description?.trim() ? `Other: ${description.trim()}` : "Other";
  return EXTRA_CHARGE_TYPES.find((item) => item.key === chargeType)?.label ?? chargeType;
}

export function isDoPayment(kind: string): boolean {
  return kind === "DO";
}

export function rejectIssues(reason: string): string[] {
  if (!reason.trim()) return ["A reason is required"];
  return [];
}

/** A rejected request can be edited and sent back to Pending Approval. The rejection itself is kept. */
export function afterRedo(status: string): "DRAFT" | null {
  return status === "REJECTED" ? "DRAFT" : null;
}

export type TelexAnswer = "yes" | "no" | "";

/** Stored null is unanswered. True is Yes. False is an explicit No. */
export function telexAnswerOf(value: boolean | null | undefined): TelexAnswer {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "";
}

/** Daily telex reminder starts at 09:00 Nairobi and can still be raised later that day. */
export function telexReminderOpen(now: Date): boolean {
  const hour = Number(nairobiDateTimeLocal(now).slice(11, 13));
  return Number.isFinite(hour) && hour >= 9;
}

export function telexDaysPending(markedNoAt: Date | string | null | undefined, today: string): number {
  const day = isoDate(markedNoAt instanceof Date ? markedNoAt : markedNoAt || null);
  if (!day) return 0;
  return Math.max(0, daysBetween(day, today));
}

/** Show a saved follow-up as a readable name. Older rows stored a user id. */
export function telexFollowUpText(input: { name?: string | null; userName?: string | null; stored?: string | null }): string {
  return (input.name || "").trim() || (input.userName || "").trim() || (input.stored || "").trim();
}

/** Keep a typed follow-up name. Bind a user id only when the text matches one active user. */
export function matchTelexFollowUp(typed: string, users: { id: string; name: string }[]): { name: string; userId: string | null } {
  const name = typed.trim();
  if (!name) return { name: "", userId: null };
  const byId = users.find((user) => user.id === name);
  if (byId) return { name: byId.name, userId: byId.id };
  const byName = users.filter((user) => user.name.trim().toLowerCase() === name.toLowerCase());
  if (byName.length === 1) return { name, userId: byName[0].id };
  return { name, userId: null };
}

export function doStatusIssues(input: {
  paid?: boolean;
  paidAt?: string | null;
  hasPop?: boolean;
  issued?: boolean;
  doExpiry?: string | null;
  guaranteeExpiry?: string | null;
  hasGuarantee: boolean;
  telex?: TelexAnswer | null;
  telexConfirmedBy?: string | null;
  telexAskedWho?: string | null;
  telexFollowUpId?: string | null;
  telexFollowUp?: string | null;
  lodged?: boolean;
  previouslyLodged?: boolean;
  depositNeeded?: boolean;
  hasDepositProof?: boolean;
}): string[] {
  const issues: string[] = [];
  const telex = input.telex === "yes" || input.telex === "no" ? input.telex : "";
  if (input.paid) {
    if (!input.paidAt?.trim()) issues.push("Paid at is required");
    if (!input.hasPop) issues.push("Proof of payment is required");
  }
  if (!telex) issues.push("Choose Yes or No for telex release");
  if (telex === "yes" && !input.telexConfirmedBy?.trim()) issues.push("Confirmed by is required");
  if (telex === "no" && !input.telexAskedWho?.trim()) issues.push("Asked who? is required");
  if (telex === "no" && !(input.telexFollowUp || input.telexFollowUpId || "").trim()) issues.push("Who is following up is required");
  issues.push(...doLodgedIssues({ lodged: input.lodged, previouslyLodged: input.previouslyLodged, telex }));
  if (input.issued) issues.push(...doIssuedBlockers({ telex, depositNeeded: input.depositNeeded, hasDepositProof: input.hasDepositProof }));
  if (input.issued && telex === "yes") {
    if (!input.doExpiry) issues.push("DO Expiry Date is required");
    if (!input.guaranteeExpiry) issues.push("Guarantee Expiry Date is required");
    if (!input.hasGuarantee) issues.push("Guarantee document is required");
  }
  return issues;
}

export function doIssuedComplete(input: { issued?: boolean; doExpiry?: string | null; guaranteeExpiry?: string | null }): boolean {
  return Boolean(input.issued && input.doExpiry && input.guaranteeExpiry);
}

export const ENTRY_NUMBER_MESSAGE = "Entered value is not valid entry number, if no entry registered, leave blank";

/** Two-digit calendar year in Nairobi, e.g. "26" on 11 Dec 2026. */
export function entryYearPrefix(today = nairobiToday()): string {
  return today.slice(2, 4);
}

/** Previous Nairobi calendar year, so a December entry can still be recorded in January. */
export function previousEntryYearPrefix(today = nairobiToday()): string {
  const year = Number(today.slice(0, 4));
  return String((year - 1) % 100).padStart(2, "0");
}

/** Blank is allowed. An unchanged stored number stays allowed. A new or edited number must start with the current or previous Nairobi year. */
export function entryNumberIssue(value: string | null | undefined, previous?: string | null, today = nairobiToday()): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (trimmed === (previous ?? "").trim()) return null;
  const allowed = [entryYearPrefix(today), previousEntryYearPrefix(today)];
  return allowed.some((prefix) => trimmed.startsWith(prefix)) ? null : ENTRY_NUMBER_MESSAGE;
}

export function entryIssues(input: { status: string; entryNumber?: string | null; station?: string | null; previousEntryNumber?: string | null; today?: string }): string[] {
  if (input.status !== "REGISTERED" && input.status !== "NOT_REGISTERED") return ["Choose Entry Registered or Not Registered"];
  if (input.status === "NOT_REGISTERED") return [];
  const yearIssue = entryNumberIssue(input.entryNumber, input.previousEntryNumber, input.today);
  if (yearIssue) return [yearIssue];
  const missingNumber = !input.entryNumber?.trim();
  const missingStation = !ENTRY_STATIONS.includes((input.station || "") as (typeof ENTRY_STATIONS)[number]);
  if (missingNumber && missingStation) return ["Entry Number and Station of registration are required"];
  if (missingNumber) return ["Entry Number is required"];
  if (missingStation) return ["Station of registration is required"];
  return [];
}

export function statementClientTabs(labels: string[]): string[] {
  const known = new Set<string>(STATEMENT_CLIENTS);
  const extras = [...new Set(labels.map((label) => label.trim()).filter((label) => label && !known.has(label)))].sort();
  return [...STATEMENT_CLIENTS, ...extras];
}

export type ClockTone = "green" | "amber" | "red";

/** Free storage ends on gated-in + 5 days. Day 0 is the last free day. */
export function storageClock(gatedIn: string, today: string, freeDays = STORAGE_FREE_DAYS): { daysLeft: number; overdue: boolean; tone: ClockTone } {
  const daysLeft = freeDays - Math.max(0, daysBetween(gatedIn, today));
  const tone: ClockTone = daysLeft > 2 ? "green" : daysLeft >= 1 ? "amber" : "red";
  return { daysLeft, overdue: daysLeft < 0, tone };
}

export function storageDue(daysLeft: number): boolean {
  return daysLeft === 2 || daysLeft === 1 || daysLeft <= 0;
}

export function expiryDue(daysLeft: number): boolean {
  return daysLeft === 3 || daysLeft === 1 || daysLeft === 0;
}

export type WatchRole = "UPDATES" | "DELIVERY" | "EMPTY";

export function storageWatchRole(input: { entryRegistered: boolean; issued: boolean; emptyStillOpen: boolean }): WatchRole | null {
  if (!input.entryRegistered) return "UPDATES";
  if (!input.issued) return "DELIVERY";
  if (input.emptyStillOpen) return "EMPTY";
  return null;
}

export type ExpiryState = "none" | "ok" | "soon" | "overdue";

export function expiryState(date: string | null | undefined, today: string): ExpiryState {
  if (!date) return "none";
  const days = daysBetween(today, date);
  if (days < 0) return "overdue";
  if (days <= EXPIRY_SOON_DAYS) return "soon";
  return "ok";
}

export function emptyClock(gateInDate: string, today: string): {
  daysSince: number;
  daysLeft: number;
  detentionDays: number;
  due: boolean;
  overdue: boolean;
} {
  const daysSince = Math.max(0, daysBetween(gateInDate, today));
  const daysLeft = Math.max(0, EMPTY_FREE_DAYS - daysSince);
  const detentionDays = Math.max(0, daysSince - EMPTY_FREE_DAYS);
  return {
    daysSince,
    daysLeft,
    detentionDays,
    due: detentionDays === 0 && daysLeft <= EXPIRY_SOON_DAYS,
    overdue: detentionDays > 0,
  };
}

export function returnMissing(input: {
  dateReturned?: string | null;
  confirmedBy?: string | null;
  hasEir: boolean;
  depot?: string | null;
  dropConfirmed?: boolean;
}): string[] {
  const missing: string[] = [];
  if (!input.dateReturned) missing.push("Date returned");
  if (!input.confirmedBy?.trim()) missing.push("Confirmed by");
  if (!input.hasEir) missing.push("Interchange (EIR)");
  if (!input.depot?.trim()) missing.push("Depot name");
  if (input.dropConfirmed === false) missing.push("Drop confirmed");
  return missing;
}

export function containerReturned(input: {
  dateReturned?: string | null;
  confirmedBy?: string | null;
  hasEir: boolean;
  depot?: string | null;
  dropConfirmed?: boolean;
}): boolean {
  return returnMissing(input).length === 0;
}

export function allContainersReturned(flags: boolean[]): boolean {
  return flags.length > 0 && flags.every(Boolean);
}

/** CFS amount and the CFS invoice are both required before a statement line can be saved. */
export function statementIssues(draft: AccountingDraft, attached: Record<string, boolean> = {}): string[] {
  const issues: string[] = [];
  if (!(draft.portCfs > 0)) issues.push("PORT/CFS CHARGES are required");
  if (!attached.portCfs) issues.push("Invoice required");
  if (!draft.destination.trim()) issues.push("Destination is required");
  if (!isNairobi(draft.destination) && !(draft.extraTransport > 0)) {
    issues.push("EXTRA TRANSPORT is required when the destination is not Nairobi");
  }
  return issues;
}

export function statementComplete(draft: AccountingDraft, attached: Record<string, boolean> = {}): boolean {
  return statementIssues(draft, attached).length === 0;
}

export function monthKeyFromDate(iso: string | null | undefined): string {
  return (iso || "").slice(0, 7);
}

export function previousMonthKey(today: string): string {
  const [year, month] = today.slice(0, 7).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function inFirstWeek(today: string): boolean {
  return Number(today.slice(8, 10)) <= 7;
}

export function monthLocked(input: { closed: boolean; total: number; complete: number }): boolean {
  if (input.closed) return true;
  return input.total > 0 && input.complete === input.total;
}

export function canModifyLockedMonth(isAdminUser: boolean, locked: boolean): boolean {
  return !locked || isAdminUser;
}

export type ChargeSource = {
  date: string | null;
  reference: string;
  blNumber: string;
  description: string;
  debit: number;
  credit: number;
};

export type LedgerRow = {
  date: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Charge lines from a statement, in the same order the PDF prints them, plus any payments. */
export function chargeLinesForStatement(
  row: {
    gateInDate: string | null;
    entryNumber: string;
    blNumber: string;
    consigneeName?: string | null;
    destination?: string | null;
    containers?: { size?: string | null; containerType?: string | null }[];
    goodsDescription?: string | null;
    draft: AccountingDraft;
    extras: { label?: string; ksh: number; invoiceRef?: string; sideBySide?: string }[];
  },
  credits: { date: string; reference: string; description: string; amount: number }[] = [],
): ChargeSource[] {
  const money = accountingBreakdown(row.draft);
  const reference = row.entryNumber.trim() || row.blNumber;
  const goods = row.goodsDescription === undefined ? "" : ` · ${goodsLabel(row.goodsDescription)}`;
  const shown = blWithContainers(row.blNumber, row.containers);
  const who = row.consigneeName ? ` · ${row.consigneeName}` : "";
  const dest = row.destination === undefined ? "" : ` · Destination ${destinationLabel(row.destination)}`;
  const charges: ChargeSource[] = money.lines.map((line) => ({
    date: row.gateInDate,
    reference,
    blNumber: row.blNumber,
    description: `${shown}${who}${dest} · ${line.label}${goods}`,
    debit: line.ksh > 0 ? line.ksh : 0,
    credit: line.ksh < 0 ? round2(-line.ksh) : 0,
  }));
  for (const extra of row.extras) {
    if (!extra.ksh) continue;
    charges.push({
      date: row.gateInDate,
      reference,
      blNumber: row.blNumber,
      description: `${shown}${who}${dest} · ${extra.label || "Extra charge"}${extra.invoiceRef ? ` · ${extra.invoiceRef}` : ""}${extra.sideBySide ? ` · ${extra.sideBySide}` : ""}${goods}`,
      debit: extra.ksh > 0 ? extra.ksh : 0,
      credit: extra.ksh < 0 ? round2(-extra.ksh) : 0,
    });
  }
  for (const credit of credits) {
    charges.push({
      date: credit.date,
      reference: credit.reference,
      blNumber: row.blNumber,
      description: credit.description,
      debit: 0,
      credit: credit.amount,
    });
  }
  return charges;
}

export function statementLedger(lines: ChargeSource[]): { rows: LedgerRow[]; totalDebit: number; totalCredit: number; balance: number } {
  const sorted = [...lines].sort((a, b) => {
    const date = (a.date ?? "").localeCompare(b.date ?? "");
    if (date !== 0) return date;
    const bl = a.blNumber.localeCompare(b.blNumber);
    if (bl !== 0) return bl;
    return a.description.localeCompare(b.description);
  });
  let balance = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows = sorted.map((line) => {
    const debit = round2(line.debit);
    const credit = round2(line.credit);
    totalDebit = round2(totalDebit + debit);
    totalCredit = round2(totalCredit + credit);
    balance = round2(balance + debit - credit);
    return { date: line.date ?? "", reference: line.reference, description: line.description, debit, credit, balance };
  });
  return { rows, totalDebit, totalCredit, balance };
}

export function statementPeriod(month: string | null | undefined, from: string | null | undefined, to: string | null | undefined, dates: (string | null | undefined)[]): { from: string; to: string } {
  const start = from?.slice(0, 10);
  const end = to?.slice(0, 10);
  if (start && end) return { from: start, to: end };
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [year, mon] = month.split("-").map(Number);
    const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
  }
  const present = dates.map((date) => date?.slice(0, 10) || "").filter(Boolean).sort();
  if (present.length) return { from: present[0], to: present[present.length - 1] };
  return { from: "", to: "" };
}

export function statementFileName(client: string, from: string, to: string): string {
  const safe = client.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "All clients";
  return `Statement ${safe} ${from}-${to}.xlsx`;
}

export type AlertItem = { tone: "red" | "amber"; title: string; detail: string; href: string };

export type DashboardFacts = {
  today: string;
  urgentPayments: { id: string; blNumber: string }[];
  rejected: { id: string; blNumber: string }[];
  pendingApprovals: { id: string; blNumber: string; label: string }[];
  missingCfs: { id: string; blNumber: string }[];
  emptyAlerts: { id: string; blNumber: string; detail: string }[];
  expiryAlerts: { id: string; blNumber: string; detail: string }[];
  storageAlerts?: { id: string; blNumber: string; detail: string; role: string }[];
  pluggingAlerts?: { id: string; blNumber: string; detail: string }[];
  incompletePrevious: { id: string; blNumber: string }[];
  etasDue: { id: string; blNumber: string }[];
};

export function dashboardAlerts(roleKeys: string[], facts: DashboardFacts): AlertItem[] {
  const admin = roleKeys.includes("OWNER");
  const items: AlertItem[] = [];
  const show = (key: string) => admin || roleKeys.includes(key);
  if (show("DELIVERY")) {
    for (const row of facts.urgentPayments) {
      items.push({ tone: "red", title: `Urgent payment · ${row.blNumber}`, detail: "Shipping invoice is due within 2 days of gate in.", href: `/delivery/${row.id}` });
    }
    for (const row of facts.rejected) {
      items.push({ tone: "amber", title: `Rejected · ${row.blNumber}`, detail: "Accounts sent this payment back.", href: `/delivery?tab=rejected` });
    }
    for (const row of facts.expiryAlerts) {
      items.push({ tone: "amber", title: `Expiry · ${row.blNumber}`, detail: row.detail, href: `/delivery/${row.id}?tab=status` });
    }
  }
  if (show("ACCOUNTANT")) {
    for (const row of facts.pluggingAlerts ?? []) {
      items.push({ tone: "amber", title: `Plugging · ${row.blNumber}`, detail: row.detail, href: `/accounting/${row.id}` });
    }
    for (const row of facts.pendingApprovals) {
      items.push({ tone: "amber", title: `Pending approval · ${row.blNumber}`, detail: row.label, href: "/accounting?tab=approval" });
    }
    for (const row of facts.missingCfs) {
      items.push({ tone: "red", title: `CFS missing · ${row.blNumber}`, detail: "The statement needs the port/CFS amount and invoice.", href: `/accounting/${row.id}` });
    }
    if (inFirstWeek(facts.today)) {
      for (const row of facts.incompletePrevious) {
        items.push({ tone: "amber", title: `Last month incomplete · ${row.blNumber}`, detail: "Previous month statement is still open.", href: "/accounting?tab=statements" });
      }
    }
  }
  if (show("EMPTY")) {
    for (const row of facts.emptyAlerts) {
      items.push({ tone: "red", title: `Empty return · ${row.blNumber}`, detail: row.detail, href: `/empty/${row.id}` });
    }
  }
  if (show("UPDATES")) {
    for (const row of facts.etasDue) {
      items.push({ tone: "red", title: `ETA due · ${row.blNumber}`, detail: "Awaiting discharge.", href: "/updates?tab=discharge" });
    }
  }
  for (const row of facts.storageAlerts ?? []) {
    if (!show(row.role)) continue;
    const href = row.role === "UPDATES" ? "/updates?tab=gate" : row.role === "EMPTY" ? "/empty" : "/delivery";
    items.push({ tone: "red", title: `Storage · ${row.blNumber}`, detail: row.detail, href });
  }
  if (admin) {
    if (!inFirstWeek(facts.today)) {
      for (const row of facts.incompletePrevious) {
        items.push({ tone: "amber", title: `Previous month incomplete · ${row.blNumber}`, detail: "Statement for the last gate-in month is not finished.", href: "/accounting?tab=statements" });
      }
    }
  }
  return items;
}
