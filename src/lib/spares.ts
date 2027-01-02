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
  { name: "Electrical & lights", prefix: "ELC" },
  { name: "Tyres & wheels", prefix: "TYR" },
  { name: "Lubricants & fluids", prefix: "LUB" },
  { name: "General", prefix: "GEN" },
] as const;

export function spareCategoryPrefix(category: string): string {
  const needle = category.trim().toLowerCase();
  const found = SPARE_CATEGORIES.find((item) => item.name.toLowerCase() === needle || item.prefix.toLowerCase() === needle);
  if (found) return found.prefix;
  if (needle === "electrical" || needle === "tyres" || needle === "lubricants") {
    return needle === "electrical" ? "ELC" : needle === "tyres" ? "TYR" : "LUB";
  }
  return "GEN";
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

export function sparePlateQueryReady(query: string): boolean {
  return normalizeSparePlate(query).length >= 2;
}

export function spareTruckMatchesQuery(registration: string, query: string): boolean {
  const needle = normalizeSparePlate(query);
  if (needle.length < 2) return false;
  return normalizeSparePlate(registration).includes(needle);
}

export function spareBillToName(ownerName: string): string {
  const key = spareOwnerKey(ownerName);
  if (key === "CARGOKING EXPRESS LTD" || key === "YUSUF ABDULLAHI NEXUS") return key;
  return (ownerName || "").trim();
}

export function spareCustomerMatchesOwner(customerName: string, ownerName: string): boolean {
  const customer = spareOwnerKey(customerName);
  const owner = spareBillToName(ownerName);
  if (!customer || !owner) return false;
  if (customer === owner) return true;
  if (owner === "CARGOKING EXPRESS LTD") return customer.includes("CARGOKING");
  if (owner === "YUSUF ABDULLAHI NEXUS") return customer.includes("NEXUS");
  return false;
}

export const SPARES_SETTINGS_KEY = "spares";
export const DEFAULT_SPARE_DUPLICATE_DAYS = 14;
export const DEFAULT_SPARE_WARNING_DAYS = 60;

export type SpareIssueHistory = {
  plate: string;
  partId: string;
  partCode?: string;
  at: Date | string;
  status: string;
  invoiceNo?: string | null;
  jobCardNo?: string | null;
};

export function spareDuplicateDays(value: unknown): number {
  const days = Math.round(Number(value));
  if (!Number.isFinite(days) || days < 1) return DEFAULT_SPARE_DUPLICATE_DAYS;
  return Math.min(days, 365);
}

export function spareWarningDays(value: unknown, blockDays = DEFAULT_SPARE_DUPLICATE_DAYS): number {
  const days = Math.round(Number(value));
  const floor = Math.max(1, spareDuplicateDays(blockDays));
  if (!Number.isFinite(days) || days < 1) return Math.max(DEFAULT_SPARE_WARNING_DAYS, floor);
  return Math.min(Math.max(days, floor), 730);
}

function spareDay(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function spareDaysAgo(previousAt: Date | string, now = new Date()): number {
  const from = spareDay(previousAt);
  const to = spareDay(now);
  if (!from || !to) return 0;
  return Math.max(0, Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000));
}

export function spareDisplayDate(value: Date | string): string {
  const iso = spareDay(value);
  if (!iso) return "—";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function sameSparePart(row: SpareIssueHistory, partId: string, partCode = ""): boolean {
  if (partCode && row.partCode) return row.partCode.trim().toUpperCase() === partCode.trim().toUpperCase();
  return row.partId === partId;
}

/** Most recent approved issue of the same part code to the same plate inside the window. */
export function sparePreviousIssue(
  previous: SpareIssueHistory[],
  plate: string,
  partId: string,
  now = new Date(),
  days = DEFAULT_SPARE_DUPLICATE_DAYS,
  partCode = "",
): SpareIssueHistory | null {
  const key = normalizeSparePlate(plate);
  const windowDays = spareDuplicateDays(days);
  const since = now.getTime() - windowDays * 24 * 60 * 60 * 1000;
  let found: SpareIssueHistory | null = null;
  let foundAt = 0;
  for (const row of previous) {
    if (row.status !== "APPROVED" || !sameSparePart(row, partId, partCode)) continue;
    if (normalizeSparePlate(row.plate) !== key) continue;
    const at = row.at instanceof Date ? row.at : new Date(row.at);
    if (Number.isNaN(at.getTime()) || at.getTime() < since) continue;
    if (!found || at.getTime() >= foundAt) {
      found = row;
      foundAt = at.getTime();
    }
  }
  return found;
}

export function spareIssueIsDuplicate(
  previous: SpareIssueHistory[],
  plate: string,
  partId: string,
  now = new Date(),
  days = DEFAULT_SPARE_DUPLICATE_DAYS,
  partCode = "",
): boolean {
  return Boolean(sparePreviousIssue(previous, plate, partId, now, days, partCode));
}

export function spareDuplicateWarning(input: {
  days: number;
  plate: string;
  partCode: string;
  previousAt: Date | string;
  invoiceNo?: string | null;
  jobCardNo?: string | null;
}): string {
  const invoice = (input.invoiceNo || "").trim() || "—";
  const job = (input.jobCardNo || "").trim() || "—";
  return `Same part ${input.partCode} went to ${input.plate} within ${spareDuplicateDays(input.days)} days. Previous issue ${spareDisplayDate(input.previousAt)} · invoice ${invoice} · job card ${job}. A Spares manager or admin must approve the repeat.`;
}

/** Soft warning: same part on the same plate after the block window and inside the warning window. */
export function spareSoftRepeatWarning(input: {
  plate: string;
  previousAt: Date | string;
  invoiceNo?: string | null;
  jobCardNo?: string | null;
  now?: Date;
}): string {
  const days = spareDaysAgo(input.previousAt, input.now || new Date());
  const invoice = (input.invoiceNo || "").trim() || "—";
  const job = (input.jobCardNo || "").trim() || "—";
  return `${input.plate} got this same part ${days} days ago (${spareDisplayDate(input.previousAt)}, invoice ${invoice}, job card ${job})`;
}

export function spareRepeatLevel(daysAgo: number, blockDays: number, warningDays: number): "block" | "warn" | null {
  if (daysAgo <= spareDuplicateDays(blockDays)) return "block";
  if (daysAgo <= spareWarningDays(warningDays, blockDays)) return "warn";
  return null;
}

export function weightedSpareCost(oldQty: number, oldCost: number, receivedQty: number, unitCost: number): number {
  const qty = oldQty + receivedQty;
  if (qty <= 0) return unitCost;
  return Math.round((oldQty * oldCost + receivedQty * unitCost) / qty);
}

export function spareMarginKes(sellPriceKes: number, costKes: number): number {
  return sellPriceKes - costKes;
}

/** An approved selling price is a whole KES amount above zero. */
export function spareHasApprovedPrice(sellPriceKes: number | null | undefined): boolean {
  return Number(sellPriceKes) > 0;
}

/** Received stock with no approved price and no pending proposal still needs a selling price. */
export function spareNeedsSellingPrice(input: {
  receivedQty: number;
  sellPriceKes: number;
  pendingSellPriceKes?: number | null;
}): boolean {
  return input.receivedQty > 0 && !spareHasApprovedPrice(input.sellPriceKes) && input.pendingSellPriceKes == null;
}

/** Selling price from latest cost and markup percent, rounded to whole KES. */
export function sparePriceFromMargin(costKes: number, marginPercent: number): number {
  if (!Number.isFinite(costKes) || !Number.isFinite(marginPercent) || costKes < 0) return 0;
  return Math.round(costKes * (1 + marginPercent / 100));
}

/** Markup percent from selling price and latest cost. */
export function spareMarginPercent(sellPriceKes: number, costKes: number): number {
  if (!Number.isFinite(sellPriceKes) || !Number.isFinite(costKes) || costKes <= 0) return 0;
  return Math.round(((sellPriceKes - costKes) / costKes) * 100);
}

/** Gross margin percent of the selling price, e.g. 50 on 150 is 33%. */
export function spareGrossMarginPercent(sellPriceKes: number, costKes: number): number {
  if (!Number.isFinite(sellPriceKes) || !Number.isFinite(costKes) || sellPriceKes <= 0) return 0;
  return Math.round(((sellPriceKes - costKes) / sellPriceKes) * 100);
}

export function spareCurrentPriceLabel(sellPriceKes: number): string {
  return spareHasApprovedPrice(sellPriceKes)
    ? `Current price KES ${Math.round(sellPriceKes).toLocaleString("en-KE")}`
    : SPARE_NO_PRICE_YET;
}

export function sparePendingPriceLabel(pendingKes: number, costKes?: number | null, seeMargin = false): string {
  const pending = `Pending ${Math.round(pendingKes).toLocaleString("en-KE")}`;
  if (!seeMargin || costKes == null) return pending;
  const margin = Math.round(pendingKes) - Math.round(costKes);
  return `${pending} · margin ${margin.toLocaleString("en-KE")} (${spareGrossMarginPercent(pendingKes, costKes)}%)`;
}

export const SPARE_NO_PRICE_YET = "No price yet";

export function spareNeedPriceMessage(count: number): string {
  const n = Math.max(0, Math.round(Number(count) || 0));
  return `${n} part${n === 1 ? "" : "s"} ${n === 1 ? "needs" : "need"} a selling price`;
}

export function spareQtyLabel(qty: number): string {
  return Math.round(Number(qty) || 0).toLocaleString("en-KE");
}

export function spareBalanceToCome(qtyOrdered: number, qtyReceived: number): number {
  return Math.max(0, Math.round(Number(qtyOrdered) || 0) - Math.round(Number(qtyReceived) || 0));
}

/** Low stock only after a receipt, or when a reorder level is set, and qty is at or below that level. */
export function spareIsLowStock(input: { qty: number; reorderLevel: number; receivedQty: number }): boolean {
  const received = Math.max(0, Math.round(Number(input.receivedQty) || 0));
  const reorder = Math.max(0, Math.round(Number(input.reorderLevel) || 0));
  if (received <= 0 && reorder <= 0) return false;
  return Math.round(Number(input.qty) || 0) <= reorder;
}

export function spareNotYetStocked(receivedQty: number): boolean {
  return Math.max(0, Math.round(Number(receivedQty) || 0)) <= 0;
}

export const SPARE_INSIDE_OWNERS = ["CARGOKING EXPRESS LTD", "YUSUF ABDULLAHI NEXUS"] as const;
export const SPARE_OUTSIDE_TRUCK = "Outside truck";

export function spareOwnerKey(name: string | null | undefined): string {
  return (name || "").trim().replace(/\s+/g, " ").toUpperCase();
}

export function spareIsOutsideTruck(input: { typedPlate?: boolean; ownerName?: string | null }): boolean {
  if (input.typedPlate) return true;
  const key = spareOwnerKey(input.ownerName);
  return !SPARE_INSIDE_OWNERS.includes(key as typeof SPARE_INSIDE_OWNERS[number]);
}

export function spareTruckOwnerLine(plate: string, ownerName?: string | null): string {
  return `Truck: ${plate} · Owner: ${(ownerName || "").trim() || "—"}`;
}

export type SpareReceiptCostLot = { qty: number; unitCostKes: number; receivedAt: Date | string };

/** Highest unit cost among receipts that still make up stock on hand; otherwise latest receipt cost. */
export function spareFloorCostKes(input: {
  stockQty: number;
  receipts: SpareReceiptCostLot[];
  latestReceiptCostKes?: number;
  partCostKes?: number;
}): number {
  const fallback = Math.max(0, Math.round(Number(input.latestReceiptCostKes ?? input.partCostKes) || 0));
  const stockQty = Math.max(0, Math.round(Number(input.stockQty) || 0));
  if (stockQty <= 0 || !input.receipts.length) return fallback;
  const newest = [...input.receipts].sort((left, right) => +new Date(right.receivedAt) - +new Date(left.receivedAt));
  let left = stockQty;
  let highest = 0;
  let found = false;
  for (const row of newest) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, Math.round(Number(row.qty) || 0)));
    if (take <= 0) continue;
    highest = Math.max(highest, Math.round(Number(row.unitCostKes) || 0));
    found = true;
    left -= take;
  }
  return found ? highest : fallback;
}

export function spareCostFlags(input: { costKes: number; sellPriceKes: number; lastPoCostKes?: number | null }): string[] {
  const flags: string[] = [];
  if (input.costKes <= 0) flags.push("Cost is 0");
  if (input.sellPriceKes > 0 && input.costKes > 0 && spareMarginPercent(input.sellPriceKes, input.costKes) > 300) flags.push("Margin above 300%");
  if (input.lastPoCostKes && input.lastPoCostKes > 0 && input.costKes > 0) {
    const gap = Math.abs(input.costKes - input.lastPoCostKes) / input.lastPoCostKes;
    if (gap > 0.5) flags.push(`Cost is far from last PO unit cost KES ${Math.round(input.lastPoCostKes).toLocaleString("en-KE")}`);
  }
  return flags;
}

export function sparePriceBelowCost(priceKes: number, costKes: number): boolean {
  return costKes > 0 && Math.round(priceKes) <= Math.round(costKes);
}

export function spareBelowCostMessage(costKes: number, showCost = true): string {
  if (!showCost) return "Price is below cost. Check for a typo.";
  return `Price is below cost (KES ${Math.round(costKes).toLocaleString("en-KE")}). Check for a typo.`;
}

export function sparePriceOverFiveTimesCost(priceKes: number, costKes: number): boolean {
  return costKes > 0 && Math.round(priceKes) > Math.round(costKes) * 5;
}

export const SPARE_PRICE_OVER_FIVE = "Check: price is more than 5x cost";
export const SPARE_SELL_BELOW_COST = "Cannot sell at or below cost.";

export function spareReceiveLineLabel(input: {
  name: string;
  code: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostKes?: number;
}): string {
  const balance = spareBalanceToCome(input.qtyOrdered, input.qtyReceived);
  const cost = input.unitCostKes == null ? "" : ` · cost ${spareQtyLabel(input.unitCostKes)}`;
  return `${input.name} · ${input.code} · ordered ${spareQtyLabel(input.qtyOrdered)} · received ${spareQtyLabel(input.qtyReceived)} · balance to come ${spareQtyLabel(balance)}${cost}`;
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

export const SPARE_PENDING_UNPAID = "PENDING — UNPAID";

/** Approved sale still waiting for payment or credit money, or an approved credit Issue with a balance. */
export function sparePendingUnpaid(input: { kind: string; status: string; payMode: string; invoiceStatus: string; paidKes: number; totalKes: number }): boolean {
  if (input.status !== "APPROVED") return false;
  if (input.totalKes > 0 && input.paidKes >= input.totalKes) return false;
  if (input.kind === "SALE") {
    if (input.invoiceStatus === "AWAITING_PAYMENT" || input.invoiceStatus === "CREDIT_PENDING") return true;
    return input.payMode === "CREDIT" && input.invoiceStatus === "INVOICED" && input.paidKes < input.totalKes;
  }
  return input.kind === "ISSUE" && input.payMode === "CREDIT" && input.paidKes < input.totalKes;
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
