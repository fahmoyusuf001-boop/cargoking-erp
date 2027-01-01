export const SPARES_STORE_NAME = "AYG AUTO SPARES";
/** Printed beside the AYG AUTO SPARES logo on invoices, receipts, and statements. */
export const SPARES_PDF_HEADER = `AYG AUTO SPARES
P.O Box 40155 - 80100
ALONG MOMBASA RD
MAZERAS.
Tel: 0723 838 296`;
/** Future shop logo. Until that file is supplied, PDFs and screens use the existing letterhead. */
export const SPARES_LOGO_SRC = "/ayg-auto-spares-logo.png";
export const SPARES_STORE_LOCATION = "Mazeras";
export const SPARES_CLERK_ROLE = "SPARES_CLERK";
export const SPARES_MANAGER_LABEL = "Spares manager";

export const SPARE_CATEGORIES = [
  { name: "Filters", prefix: "FLT" },
  { name: "Brakes", prefix: "BRK" },
  { name: "Engine", prefix: "ENG" },
  { name: "Electrical", prefix: "ELC" },
  { name: "Tyres", prefix: "TYR" },
  { name: "Lubricants", prefix: "LUB" },
  { name: "General", prefix: "GEN" },
] as const;

export function spareCategoryPrefix(category: string): string {
  const found = SPARE_CATEGORIES.find((item) => item.name.toLowerCase() === category.trim().toLowerCase());
  return found?.prefix || "GEN";
}

/** Next code for a category, for example FLT-0013 after FLT-0012. */
export function nextSpareCode(category: string, existingCodes: string[]): string {
  const prefix = spareCategoryPrefix(category);
  let max = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
  for (const code of existingCodes) {
    const match = code.trim().match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

export function normalizeSparePlate(plate: string): string {
  return plate.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function spareIssueIsDuplicate(
  previous: { plate: string; partId: string; at: Date | string; status: string }[],
  plate: string,
  partId: string,
  now = new Date(),
): boolean {
  const key = normalizeSparePlate(plate);
  const since = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  return previous.some((row) => {
    if (row.status !== "APPROVED" || row.partId !== partId) return false;
    if (normalizeSparePlate(row.plate) !== key) return false;
    const at = row.at instanceof Date ? row.at : new Date(row.at);
    return !Number.isNaN(at.getTime()) && at.getTime() >= since;
  });
}

export function weightedSpareCost(oldQty: number, oldCost: number, receivedQty: number, unitCost: number): number {
  const qty = oldQty + receivedQty;
  if (qty <= 0) return unitCost;
  return Math.round((oldQty * oldCost + receivedQty * unitCost) / qty);
}

export function spareMarginKes(sellPriceKes: number, costKes: number): number {
  return sellPriceKes - costKes;
}

export function hideSpareCost<T extends { costKes?: number; unitCostKes?: number; marginKes?: number }>(row: T, seeCost: boolean): T {
  if (seeCost) return row;
  const copy = { ...row };
  delete copy.costKes;
  delete copy.unitCostKes;
  delete copy.marginKes;
  return copy;
}

export const SPARE_CREDIT_TERMS = [
  { key: "2D", label: "2 Days", days: 2 },
  { key: "1W", label: "1 Week", days: 7 },
  { key: "2W", label: "2 Weeks", days: 14 },
  { key: "1M", label: "1 Month", days: 0 },
  { key: "CUSTOM", label: "Custom date", days: 0 },
] as const;

export function spareDueDate(term: string, today: string, customDate = ""): string {
  if (term === "CUSTOM") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customDate)) throw new Error("Choose the custom due date");
    return customDate;
  }
  const found = SPARE_CREDIT_TERMS.find((item) => item.key === term);
  if (!found || term === "CUSTOM") throw new Error("Choose a credit term");
  if (term === "1M") {
    const [year, month, day] = today.split("-").map(Number);
    const next = new Date(Date.UTC(year, month, day));
    return next.toISOString().slice(0, 10);
  }
  const start = new Date(`${today}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() + found.days);
  return start.toISOString().slice(0, 10);
}

export function spareInvoiceOverdue(input: { payMode: string; invoiceStatus: string; dueDate: Date | string | null; paidKes: number; totalKes: number }, today: string): boolean {
  if (input.payMode !== "CREDIT" || input.invoiceStatus !== "INVOICED") return false;
  if (input.paidKes >= input.totalKes) return false;
  const due = input.dueDate instanceof Date ? input.dueDate.toISOString().slice(0, 10) : String(input.dueDate || "").slice(0, 10);
  return Boolean(due) && due < today;
}

export function spareStatementFileName(customer: string, day: string): string {
  const safe = customer.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Customer";
  return `${SPARES_STORE_NAME} ${safe} ${day}.pdf`;
}
