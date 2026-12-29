import { nairobiToday } from "@/lib/dates";
import { canonicalOwnerCompanyName, discountNameKey, normaliseContainer } from "@/lib/transport";

export const EPRA_PRICE_EXPIRED = "Pump price expired — please follow up with Admin to update the latest EPRA price.";
export const DISCOUNT_REVIEW_LOCK = "Company discounts from the previous cycle still need Admin review — please follow up with Admin before issuing fuel.";
export const TRUCK_NOT_REGISTERED = "Truck is not registered — no fuel allowed for unregistered trucks.";
export const TRUCK_NOT_REGISTERED_NOTICE = "Truck not registered — no fuel allowed until office registers this truck.";
export const CONTAINER_NOT_IN_RECORDS = "Container not in records. Ask the Updates team to update it.";
export const BL_NOT_IN_RECORDS = "BL not in records. Ask the Updates team to update it.";
export const ADMIN_RECORD_OVERRIDE = "Admin override: allow saving container/BL not yet in ERP records";
export const PENDING_CONTAINER_ONLY = "Pending container fuel is only for Cargoking and Nexus trucks.";
export const PENDING_CONTAINER_LABEL = "PENDING CONTAINER";

export function allowsPendingContainerFuel(truck: { ownerCompany?: string | null; truckCompany?: string | null; transporterName?: string | null; company?: string | null }): boolean {
  const owner = (truck.ownerCompany || "").trim().toUpperCase();
  if (owner === "CARGOKING" || owner === "NEXUS") return true;
  const names = [truck.truckCompany, truck.transporterName, truck.company].map((value) => (value || "").trim().toLowerCase());
  return names.some((name) => name.includes("cargoking") || name === "nexus" || name.startsWith("nexus "));
}

export function pendingTruckLockMessage(plate: string, fuelingDate: string, litres: number): string {
  const [year, month, day] = fuelingDate.split("-");
  const date = year && month && day ? `${day}/${month}/${year}` : fuelingDate;
  const shown = Number.isInteger(litres) ? String(litres) : String(litres);
  return `${plate} has an unconfirmed fuel order from ${date} (${shown} L). Confirm its container/BL in Fuel Records before fueling this truck again.`;
}

export function normaliseTruckNumber(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}

export function truckPlateKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function truckFuelDetails(truck: { ownerName?: string | null; truckCompany?: string | null; transporterName?: string | null; ownerOther?: string | null; ownerCompany?: string | null; status?: string | null }): { owner: string; company: string } | null {
  const status = (truck.status || "").toUpperCase();
  if (status === "INACTIVE" || status === "RETIRED") return null;
  const fleet = (truck.ownerCompany || "").trim().toUpperCase();
  const legacyFleet = fleet === "CARGOKING" ? "CARGOKING EXPRESS LTD" : fleet === "NEXUS" ? "NEXUS" : "";
  const earlierOwner = canonicalOwnerCompanyName(truck.ownerName) || canonicalOwnerCompanyName(truck.transporterName) || canonicalOwnerCompanyName(truck.ownerOther) || legacyFleet;
  const companyField = canonicalOwnerCompanyName(truck.truckCompany);
  const owner = canonicalOwnerCompanyName(truck.ownerName) || earlierOwner || companyField;
  const company = companyField || earlierOwner || owner;
  if (!owner && !company) return null;
  return { owner: owner || company, company: company || owner };
}
export const FUEL_COMPANY_DEFAULTS = ["CARGOKING EXPRESS LTD", "BSH LOGISTICS"];

export type FuelRecordView = {
  id: string;
  fuelingDate: string;
  truckNumber: string;
  truckOwner: string;
  truckCompany: string;
  containerNumber: string;
  containerKey: string;
  cargoType: "CONTAINERIZED" | "LOOSE";
  loadNote: string;
  blNumber: string;
  consignee: string;
  litres: number;
  pricePerLitre: number;
  basePumpPricePerLitre: number;
  discountPerLitre: number;
  buyingPricePerLitre?: number | null;
  totalCost: number;
  givenBy: string;
  approvedBy: string;
  tripStatus?: string;
  createdAt?: string;
  createdByName?: string;
  containerPending?: boolean;
  initialLitres?: number | null;
  additionalLitres?: number;
  additionalPricePerLitre?: number | null;
  additionalTotalCost?: number;
  additionalGivenByName?: string;
  additionalApprovedBy?: string;
  additionalIssuedAt?: string;
};

export function parseAdditionalLitres(value: string | number | null | undefined): number | null {
  if (value == null || String(value).trim() === "") return null;
  const litres = Number(value);
  if (!Number.isFinite(litres) || litres < 0) return null;
  return Math.round(litres * 100) / 100;
}

export function fuelLitresNote(row: Pick<FuelRecordView, "initialLitres" | "additionalLitres" | "litres">): string {
  const additional = Number(row.additionalLitres || 0);
  if (!(additional > 0)) return "";
  const initial = row.initialLitres == null ? Math.round((row.litres - additional) * 100) / 100 : row.initialLitres;
  return `${initial} L + ${additional} L`;
}

export type EpraPriceRow = {
  pricePerLitre: number;
  buyingPricePerLitre?: number | null;
  cycleStart: string;
  confirmedAt: string;
  updatedByName: string;
};

export const DISCOUNT_REVIEW_ALERT = "EPRA price cycle updated — please review and re-approve Company Discounts for this cycle.";

export type DiscountReviewRow = {
  companyName: string;
  discountPerLitre: number;
  cycleStart: string;
  reviewStatus: string;
  approvedAt: Date | string;
};

function approvedAtMs(value: Date | string): number {
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : 0;
}

/** Latest discount action for each company, newest approval first. */
export function latestDiscountByCompany<T extends DiscountReviewRow>(rows: T[]): T[] {
  const latest = new Map<string, T>();
  const ordered = [...rows].sort((a, b) => approvedAtMs(b.approvedAt) - approvedAtMs(a.approvedAt));
  for (const row of ordered) {
    const key = discountNameKey(row.companyName);
    if (!latest.has(key)) latest.set(key, row);
  }
  return [...latest.values()];
}

/**
 * A carried-over company discount still needs Admin review when the latest action
 * for that company is a previous-cycle discount greater than zero.
 * A later removal (0) does not carry into later cycles.
 */
export function companyDiscountNeedsReview(row: DiscountReviewRow, cycleStart: string): boolean {
  if (row.reviewStatus === "REMOVED" || !(row.discountPerLitre > 0)) return false;
  if (row.cycleStart === cycleStart && row.reviewStatus === "APPROVED") return false;
  return row.cycleStart !== cycleStart && (row.reviewStatus === "APPROVED" || row.reviewStatus === "NEEDS_REVIEW");
}

export function discountsNeedingReview(rows: DiscountReviewRow[], cycleStart: string): DiscountReviewRow[] {
  return latestDiscountByCompany(rows).filter((row) => companyDiscountNeedsReview(row, cycleStart));
}

export function discountReviewLocksFuel(rows: DiscountReviewRow[], cycleStart: string): boolean {
  return discountsNeedingReview(rows, cycleStart).length > 0;
}

export function epraCycleEnd(cycleStart: string): string {
  const [year, month] = cycleStart.split("-").map(Number);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-14`;
}

export function fuelingInCycle(fuelingDate: string, cycleStart: string): boolean {
  return fuelingDate >= cycleStart && fuelingDate <= epraCycleEnd(cycleStart);
}

export function discountedPumpPrice(basePrice: number, discountPerLitre: number): number {
  return Math.round((basePrice - discountPerLitre) * 100) / 100;
}

export function discountRateNote(basePrice: number, discountPerLitre: number): string {
  const effective = discountedPumpPrice(basePrice, discountPerLitre);
  if (!(discountPerLitre > 0)) return `KES ${effective.toLocaleString("en-KE")} /L`;
  return `KES ${effective.toLocaleString("en-KE")} /L (Discounted −${discountPerLitre} KES from EPRA ${basePrice.toLocaleString("en-KE")})`;
}

/** EPRA cycle starts on the 15th in Africa/Nairobi. Before the 15th, the cycle began on the previous month's 15th. */
export function epraCycleStart(now: Date = new Date()): string {
  const today = nairobiToday(now);
  const [year, month, day] = today.split("-").map(Number);
  if (day >= 15) return `${year}-${String(month).padStart(2, "0")}-15`;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return `${prevYear}-${String(prevMonth).padStart(2, "0")}-15`;
}

export function epraPriceActive(price: Pick<EpraPriceRow, "cycleStart" | "confirmedAt"> | null | undefined, now: Date = new Date()): boolean {
  if (!price) return false;
  const cycle = epraCycleStart(now);
  if (price.cycleStart === cycle) return true;
  const cycleStart = Date.parse(`${cycle}T00:00:00+03:00`);
  const confirmed = Date.parse(price.confirmedAt);
  return Number.isFinite(cycleStart) && Number.isFinite(confirmed) && confirmed >= cycleStart;
}

export function fuelMonthKey(fuelingDate: string): string {
  return fuelingDate.slice(0, 7);
}

export function fuelMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  if (!year || !month) return monthKey;
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function fuelTotal(litres: number, pricePerLitre: number): number {
  return Math.round(litres * pricePerLitre * 100) / 100;
}

export function fuelPaidLabel(litres: number): string {
  const shown = Number.isInteger(litres) ? String(litres) : litres.toLocaleString("en-KE", { maximumFractionDigits: 2 });
  return `Fuel Paid · ${shown} L`;
}

export function fuelContainerKey(value: string): string {
  return normaliseContainer(value);
}

export function recordsInMonth(records: FuelRecordView[], monthKey: string): FuelRecordView[] {
  if (monthKey === "all") return records;
  return records.filter((row) => fuelMonthKey(row.fuelingDate) === monthKey);
}

function searchKey(value: string | null | undefined): string {
  return (value || "").toLowerCase().replace(/[\s-]+/g, "");
}

/** Match a container, a BL, a truck, or a company. A BL also matches containerized fuelings linked to that BL. */
export function fuelRecordMatches(row: FuelRecordView, query: string): boolean {
  const raw = query.trim().toLowerCase();
  if (!raw) return true;
  const compact = searchKey(raw);
  const hay = [
    searchKey(row.containerNumber),
    searchKey(row.containerKey),
    searchKey(row.blNumber),
    searchKey(row.truckNumber),
    (row.truckCompany || "").toLowerCase(),
    (row.truckOwner || "").toLowerCase(),
    (row.loadNote || "").toLowerCase(),
  ];
  return hay.some((value) => value.includes(compact) || value.includes(raw));
}

/** A typed search looks across every month so older fuelings are not hidden. */
export function searchFuelRecords(records: FuelRecordView[], query: string, monthKey: string): FuelRecordView[] {
  const scoped = query.trim() ? records : recordsInMonth(records, monthKey);
  return scoped.filter((row) => fuelRecordMatches(row, query));
}

export function fuelMonthSummary(records: FuelRecordView[]) {
  return {
    fuelings: records.length,
    litres: Math.round(records.reduce((sum, row) => sum + row.litres, 0) * 100) / 100,
    spend: Math.round(records.reduce((sum, row) => sum + row.totalCost, 0) * 100) / 100,
  };
}

function monthDay(monthKey: string, day: number): string {
  return `${monthKey}-${String(day).padStart(2, "0")}`;
}

function displayDay(iso: string): string {
  return iso.split("-").reverse().join("/");
}

export function fuelMonthWeeks(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const spans = [[1, 7], [8, 14], [15, 21], [22, 28], [29, last]] as const;
  return spans
    .filter(([start]) => start <= last)
    .map(([start, end], index) => {
      const from = Math.min(start, last);
      const to = Math.min(end, last);
      return {
        week: index + 1,
        start: monthDay(monthKey, from),
        end: monthDay(monthKey, to),
        days: to - from + 1,
        label: `Week ${index + 1}: ${displayDay(monthDay(monthKey, from))}–${displayDay(monthDay(monthKey, to))}`,
      };
    });
}

export function fuelConsumptionAnalytics(records: FuelRecordView[], monthKey: string) {
  const scoped = recordsInMonth(records, monthKey);
  const weeks = fuelMonthWeeks(monthKey).map((week) => {
    const rows = scoped.filter((row) => row.fuelingDate >= week.start && row.fuelingDate <= week.end);
    const summary = fuelMonthSummary(rows);
    return {
      ...week,
      fuelings: summary.fuelings,
      litres: summary.litres,
      avgLitresPerDay: Math.round((summary.litres / week.days) * 100) / 100,
      spend: summary.spend,
      ...fuelProfit(rows),
    };
  });
  const byDay = new Map<string, number>();
  for (const row of scoped) byDay.set(row.fuelingDate, Math.round(((byDay.get(row.fuelingDate) || 0) + row.litres) * 100) / 100);
  let peakDay: { date: string; litres: number } | null = null;
  for (const [date, litres] of byDay) {
    if (!peakDay || litres > peakDay.litres) peakDay = { date, litres };
  }
  const [year, month] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthSummary = fuelMonthSummary(scoped);
  const companies = groupFuelByCompany(scoped).map((group) => ({
    company: group.company,
    litres: group.litres,
    share: monthSummary.litres ? Math.round((group.litres / monthSummary.litres) * 1000) / 10 : 0,
    fuelings: group.fuelings,
    spend: group.spend,
    ...fuelProfit(group.rows),
    weeks: weeks.map((week) => {
      const litres = group.rows.filter((row) => row.fuelingDate >= week.start && row.fuelingDate <= week.end).reduce((sum, row) => sum + row.litres, 0);
      return { week: week.week, litres: Math.round(litres * 100) / 100 };
    }),
  }));
  return {
    month: monthKey,
    weeks,
    peakDay,
    dailyAverage: Math.round((monthSummary.litres / daysInMonth) * 100) / 100,
    litres: monthSummary.litres,
    spend: monthSummary.spend,
    ...fuelProfit(scoped),
    companies,
    maxWeekLitres: Math.max(0, ...weeks.map((week) => week.litres)),
  };
}

export function fuelProfit(records: FuelRecordView[]) {
  const discountsGiven = Math.round(records.reduce((sum, row) => sum + row.litres * (row.discountPerLitre || 0), 0) * 100) / 100;
  const priced = records.filter((row) => row.buyingPricePerLitre != null && Number(row.buyingPricePerLitre) > 0);
  if (!priced.length) return { discountsGiven, profit: null as number | null, margin: null as number | null };
  const litres = priced.reduce((sum, row) => sum + row.litres, 0);
  const profit = Math.round(priced.reduce((sum, row) => sum + (row.pricePerLitre - Number(row.buyingPricePerLitre)) * row.litres, 0) * 100) / 100;
  return { discountsGiven, profit, margin: litres ? Math.round((profit / litres) * 100) / 100 : null };
}

export function groupFuelByCompany(records: FuelRecordView[]) {
  const groups = new Map<string, FuelRecordView[]>();
  for (const row of records) {
    const key = row.truckCompany.trim() || "No company";
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([company, rows]) => ({ company, rows, ...fuelMonthSummary(rows) }))
    .sort((a, b) => a.company.localeCompare(b.company));
}

export const CONTAINER_ALREADY_FUELED = "This container has already been fueled — same container cannot be given fuel twice.";
export const LOOSE_ALREADY_FUELED = "This truck has already been fueled for this Loose Cargo BL on this date.";

export function fuelCargoType(value: string | null | undefined): "CONTAINERIZED" | "LOOSE" {
  return String(value || "").trim().toUpperCase() === "LOOSE" ? "LOOSE" : "CONTAINERIZED";
}

export function looseBlKey(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, "").toUpperCase();
}

export function fuelCargoLabel(row: { cargoType?: string | null; containerNumber?: string | null; blNumber?: string | null; loadNote?: string | null }): string {
  if (fuelCargoType(row.cargoType) === "LOOSE") {
    const note = (row.loadNote || "").trim();
    return `Loose Cargo · ${row.blNumber || "BL not set"}${note ? ` · ${note}` : ""}`;
  }
  return `Containerized · ${row.containerNumber || "—"}`;
}

export function priorFuelWarning(records: { fuelingDate: string; litres: number; truckNumber?: string }[]): string | null {
  if (!records.length) return null;
  const latest = [...records].sort((a, b) => b.fuelingDate.localeCompare(a.fuelingDate))[0];
  const plate = (latest.truckNumber || "").trim() || "unknown";
  return `This container was already fueled on ${latest.fuelingDate.split("-").reverse().join("/")} (${latest.litres} L, truck ${plate}) — same container cannot be fueled twice.`;
}

export type PumpFuelSummary = {
  count: number;
  litres: number;
  totalCost: number;
  pricePerLitre: number;
  trucks: string[];
  dates: string[];
};

export function pumpFuelSummary(records: { litres: number; pricePerLitre: number; totalCost: number; truckNumber: string; fuelingDate: string }[]): PumpFuelSummary | null {
  if (!records.length) return null;
  const litres = Math.round(records.reduce((sum, row) => sum + row.litres, 0) * 100) / 100;
  const totalCost = Math.round(records.reduce((sum, row) => sum + row.totalCost, 0) * 100) / 100;
  const pricePerLitre = litres > 0 ? Math.round((totalCost / litres) * 100) / 100 : 0;
  return {
    count: records.length,
    litres,
    totalCost,
    pricePerLitre,
    trucks: [...new Set(records.map((row) => row.truckNumber).filter(Boolean))],
    dates: [...new Set(records.map((row) => row.fuelingDate).filter(Boolean))].sort(),
  };
}

export function pumpFuelBanner(summary: PumpFuelSummary, subject = "this container"): string {
  const dates = summary.dates.map((date) => date.split("-").reverse().join("/")).join(", ");
  const trucks = summary.trucks.join(", ");
  const money = summary.totalCost.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (summary.count === 1) {
    return `Pump fuel for ${subject}: ${summary.litres} L · KES ${summary.pricePerLitre.toLocaleString("en-KE")} /L · KES ${money} · ${trucks} · ${dates}`;
  }
  return `Pump fuel for ${subject}: ${summary.count} fuelings · ${summary.litres} L · effective KES ${summary.pricePerLitre.toLocaleString("en-KE")} /L · KES ${money} · ${trucks} · ${dates}`;
}

export function pumpFuelPaymentMessage(summary: PumpFuelSummary): string {
  const money = summary.totalCost.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `Container fueled at pump (${summary.litres} L · KES ${money}) — edit and update this trip's fuel before payment can proceed.`;
}

export function pumpFuelAccounted(
  trip: { fuelPaid?: boolean | null; fuelLitres?: number | null; fuelPrice?: number | null; fuelTotal?: number | null },
  summary: PumpFuelSummary | null,
): boolean {
  if (!summary) return true;
  if (!trip.fuelPaid) return false;
  const litres = Number(trip.fuelLitres || 0);
  const total = Number(trip.fuelTotal || 0);
  const price = Number(trip.fuelPrice || 0);
  if (!(litres + 0.001 >= summary.litres)) return false;
  if (total + 0.01 >= summary.totalCost) return true;
  return Math.abs(price - summary.pricePerLitre) <= 0.01 && Math.abs(total - summary.totalCost) <= 1;
}

export function fuelPaidByContainer(records: { containerKey: string; litres: number }[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of records) {
    if (!row.containerKey) continue;
    totals[row.containerKey] = Math.round(((totals[row.containerKey] || 0) + row.litres) * 100) / 100;
  }
  return totals;
}

export function validateFuelRecord(input: {
  fuelingDate?: string;
  truckNumber?: string;
  truckOwner?: string;
  truckCompany?: string;
  containerNumber?: string;
  cargoType?: string;
  blNumber?: string;
  litres?: string | number;
  pricePerLitre?: string | number;
  givenBy?: string;
  approvedBy?: string;
  containerPending?: boolean | string;
}): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.fuelingDate || ""))) return "Fueling Date is required.";
  if (!String(input.truckNumber || "").trim()) return "Truck Number is required.";
  if (!String(input.truckOwner || "").trim()) return "Truck Owner is required.";
  if (!String(input.truckCompany || "").trim()) return "Truck Company is required.";
  const pending = input.containerPending === true || input.containerPending === "1" || input.containerPending === "true";
  if (!pending && fuelCargoType(input.cargoType) === "LOOSE") {
    if (!String(input.blNumber || "").trim()) return "BL Number is required.";
  } else if (!pending && !String(input.containerNumber || "").trim()) return "Container Number is required.";
  const litres = Number(input.litres);
  if (!Number.isFinite(litres) || litres <= 0) return "Number of Litres must be greater than zero.";
  const price = Number(input.pricePerLitre);
  if (!Number.isFinite(price) || price <= 0) return "Price per Litre is required.";
  if (!String(input.givenBy || "").trim()) return "Given By is required.";
  if (!String(input.approvedBy || "").trim()) return "Approved By is required.";
  return null;
}
