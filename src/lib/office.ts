/**
 * The two-module office (Updates + Accounting).
 * Add a column by extending UPDATE_FIELDS or ACCOUNTING_FIELDS — the forms,
 * lists and exports read these lists.
 */

export const UPDATE_FIELDS = [
  { key: "dateReceived", label: "Date received", kind: "date" },
  { key: "consigneeName", label: "Consignee name", kind: "text" },
  { key: "blNumber", label: "BL number", kind: "text" },
  { key: "cargoType", label: "Cargo type", kind: "choice", options: ["CONTAINERIZED", "LOOSE CARGO"] },
  { key: "eta", label: "ETA date", kind: "date" },
  { key: "gateInDate", label: "Gate In date", kind: "date" },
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
};

/** Slot key for a charge invoice. Later fields opt in with requiresAttachment. */
export function invoiceSlot(fieldKey: string): string {
  return `invoice:${fieldKey}`;
}

export const DEFAULT_USD_TO_KSH = 135;

export type CargoChoice = "CONTAINERIZED" | "LOOSE";

export type ContainerLine = { size: string; number: string };

export function buildContainerLines(count: number, size: ContainerSize): ContainerLine[] {
  const n = Math.max(0, Math.floor(count));
  return Array.from({ length: n }, () => ({ size, number: "" }));
}

export function containerSummary(lines: { size: string }[]): string {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const size = (line.size || "").toUpperCase();
    if (!size) continue;
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([size, n]) => `${n}X${size}`)
    .join(", ");
}

const ISO_CONTAINER = /^[A-Z]{4}\d{7}$/;

/** Warning only. An empty number is not an ISO problem (the form asks for it separately). */
export function isoContainerWarning(value: string): string | null {
  const text = value.trim().toUpperCase();
  if (!text) return null;
  if (ISO_CONTAINER.test(text)) return null;
  return "Container numbers are usually 4 letters and 7 digits. You can still save this.";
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

/** ETA today or earlier, and the box has not been gated in. */
export function isPriority(eta: string | null | undefined, gateInDate: string | null | undefined, today: string): boolean {
  if (isDischarged(gateInDate)) return false;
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
    { key: "transportation", label: "TRANSPORTATION", currency: "KSH", original: draft.transportation, ksh: toKsh(draft.transportation, "KSH", rate) },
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
  "BL number",
  "Cargo",
  "Containers / cargo",
  "ETA",
  "Gate In",
  "Status",
  "Priority",
] as const;

export const ACCOUNTING_EXPORT_COLUMNS = [
  ...UPDATE_EXPORT_COLUMNS.filter((column) => column !== "Priority"),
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
  return columns.some((column) => /ksh|usd|total|charge|transportation|operations/i.test(column));
}

export function etaInRange(eta: string | null | undefined, from?: string | null, to?: string | null): boolean {
  if (!eta) return false;
  const day = eta.slice(0, 10);
  if (from && day < from.slice(0, 10)) return false;
  if (to && day > to.slice(0, 10)) return false;
  return true;
}
