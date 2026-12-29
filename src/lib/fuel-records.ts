import { addDays, nairobiToday } from "@/lib/dates";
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

function roundFuel(value: number): number {
  return Math.round(value * 100) / 100;
}

function isoDateOk(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Africa/Nairobi calendar date of a top-up. Missing or invalid timestamps fall back to fuelingDate. */
export function additionalFuelIssueDate(row: Pick<FuelRecordView, "fuelingDate" | "additionalIssuedAt">): string {
  const raw = (row.additionalIssuedAt || "").trim();
  if (!raw) return row.fuelingDate;
  if (isoDateOk(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return row.fuelingDate;
  return nairobiToday(parsed) || row.fuelingDate;
}

export type FuelIssueSlice = {
  recordId: string;
  date: string;
  litres: number;
  cost: number;
  kind: "initial" | "additional";
  truckCompany: string;
  discountPerLitre: number;
  buyingPricePerLitre: number | null;
  pricePerLitre: number;
};

/**
 * Split a fuel record into the litres/value issued on fuelingDate and any later top-up.
 * Live data stores litres = initialLitres + additionalLitres and totalCost includes additionalTotalCost.
 * After admin edits or missing fields, the two parts still add up exactly to the record totals.
 */
export function fuelIssueSlices(row: FuelRecordView): FuelIssueSlice[] {
  const additionalRaw = Number(row.additionalLitres || 0);
  const buying = row.buyingPricePerLitre == null || !(Number(row.buyingPricePerLitre) > 0) ? null : Number(row.buyingPricePerLitre);
  const base = {
    recordId: row.id,
    truckCompany: row.truckCompany,
    discountPerLitre: row.discountPerLitre || 0,
    buyingPricePerLitre: buying,
  };
  if (!(additionalRaw > 0)) {
    return [{ ...base, date: row.fuelingDate, litres: row.litres, cost: row.totalCost, kind: "initial", pricePerLitre: row.pricePerLitre }];
  }
  let additionalLitres = additionalRaw;
  if (additionalLitres > row.litres) additionalLitres = row.litres;
  additionalLitres = roundFuel(additionalLitres);
  const initialLitres = roundFuel(row.litres - additionalLitres);
  let additionalCost = Number(row.additionalTotalCost || 0);
  if (!(additionalCost > 0) && additionalLitres > 0) {
    additionalCost = fuelTotal(additionalLitres, Number(row.additionalPricePerLitre || row.pricePerLitre));
  }
  if (additionalCost > row.totalCost) additionalCost = row.totalCost;
  additionalCost = roundFuel(additionalCost);
  const initialCost = roundFuel(row.totalCost - additionalCost);
  const additionalDate = additionalFuelIssueDate(row);
  const additionalPrice = Number(row.additionalPricePerLitre || row.pricePerLitre);
  const slices: FuelIssueSlice[] = [];
  if (initialLitres > 0 || additionalLitres === 0) {
    slices.push({ ...base, date: row.fuelingDate, litres: initialLitres, cost: initialCost, kind: "initial", pricePerLitre: row.pricePerLitre });
  } else if (initialCost !== 0) {
    slices.push({ ...base, date: row.fuelingDate, litres: 0, cost: initialCost, kind: "initial", pricePerLitre: row.pricePerLitre });
  }
  if (additionalLitres > 0 || additionalCost !== 0) {
    slices.push({ ...base, date: additionalDate, litres: additionalLitres, cost: additionalCost, kind: "additional", pricePerLitre: additionalPrice });
  }
  const litreSum = roundFuel(slices.reduce((sum, slice) => sum + slice.litres, 0));
  const costSum = roundFuel(slices.reduce((sum, slice) => sum + slice.cost, 0));
  if (litreSum !== roundFuel(row.litres) || costSum !== roundFuel(row.totalCost)) {
    return [{ ...base, date: row.fuelingDate, litres: row.litres, cost: row.totalCost, kind: "initial", pricePerLitre: row.pricePerLitre }];
  }
  return slices;
}

export function fuelSlicesReconcile(row: FuelRecordView): boolean {
  const slices = fuelIssueSlices(row);
  const litres = roundFuel(slices.reduce((sum, slice) => sum + slice.litres, 0));
  const cost = roundFuel(slices.reduce((sum, slice) => sum + slice.cost, 0));
  return litres === roundFuel(row.litres) && cost === roundFuel(row.totalCost);
}

function sliceSummary(slices: FuelIssueSlice[]) {
  return {
    fuelings: new Set(slices.map((slice) => slice.recordId)).size,
    litres: roundFuel(slices.reduce((sum, slice) => sum + slice.litres, 0)),
    spend: roundFuel(slices.reduce((sum, slice) => sum + slice.cost, 0)),
  };
}

function slicesInMonth(records: FuelRecordView[], monthKey: string): FuelIssueSlice[] {
  const slices = records.flatMap(fuelIssueSlices);
  if (monthKey === "all") return slices;
  return slices.filter((slice) => slice.date.slice(0, 7) === monthKey);
}

export function fuelDayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
  return `${weekday} ${displayDay(iso)}`;
}

export function fuelEachDay(from: string, to: string): string[] {
  if (!isoDateOk(from) || !isoDateOk(to) || from > to) return [];
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

export const FUEL_RANGE_INVALID = "From date must be on or before To date.";
export const FUEL_RANGE_REQUIRED = "Choose a From date and a To date.";

export type FuelRangePreset = "today" | "yesterday" | "this-week" | "last-7" | "this-month";

export function fuelRangePreset(preset: FuelRangePreset, today = nairobiToday()): { from: string; to: string } {
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const day = addDays(today, -1);
    return { from: day, to: day };
  }
  if (preset === "this-week") {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const from = addDays(today, mondayOffset);
    return { from, to: addDays(from, 6) };
  }
  if (preset === "this-month") return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: addDays(today, -6), to: today };
}

export function fuelDateRangeError(from: string, to: string): string | null {
  if (!isoDateOk(from) || !isoDateOk(to)) return FUEL_RANGE_REQUIRED;
  if (from > to) return FUEL_RANGE_INVALID;
  return null;
}

export type FuelProfitFigures = {
  discountsGiven: number;
  profit: number | null;
  margin: number | null;
  pricedLitres: number;
  unpricedLitres: number;
  profitIncomplete: boolean;
};

export function fuelProfitFromSlices(slices: FuelIssueSlice[]): FuelProfitFigures {
  const discountsGiven = roundFuel(slices.reduce((sum, slice) => sum + slice.litres * (slice.discountPerLitre || 0), 0));
  const priced = slices.filter((slice) => slice.buyingPricePerLitre != null && slice.buyingPricePerLitre > 0);
  const pricedLitres = roundFuel(priced.reduce((sum, slice) => sum + slice.litres, 0));
  const unpricedLitres = roundFuel(slices.reduce((sum, slice) => sum + slice.litres, 0) - pricedLitres);
  if (!priced.length) {
    return { discountsGiven, profit: null, margin: null, pricedLitres: 0, unpricedLitres, profitIncomplete: unpricedLitres > 0 };
  }
  const profit = roundFuel(priced.reduce((sum, slice) => sum + (slice.cost - Number(slice.buyingPricePerLitre) * slice.litres), 0));
  return {
    discountsGiven,
    profit,
    margin: pricedLitres ? roundFuel(profit / pricedLitres) : null,
    pricedLitres,
    unpricedLitres,
    profitIncomplete: unpricedLitres > 0,
  };
}

export function fuelProfit(records: FuelRecordView[]): FuelProfitFigures {
  return fuelProfitFromSlices(records.flatMap(fuelIssueSlices));
}

export type FuelDailyRow = {
  date: string;
  label: string;
  fuelings: number;
  litres: number;
  spend: number;
  profit?: number | null;
  margin?: number | null;
  unpricedLitres?: number;
  profitIncomplete?: boolean;
};

export type FuelDailyTotals = {
  from: string;
  to: string;
  error: string | null;
  days: FuelDailyRow[];
  totals: {
    fuelings: number;
    litres: number;
    spend: number;
    profit?: number | null;
    margin?: number | null;
    unpricedLitres?: number;
    profitIncomplete?: boolean;
    pricedLitres?: number;
  };
};

export function fuelDailyTotals(records: FuelRecordView[], from: string, to: string, includeProfit = false): FuelDailyTotals {
  const error = fuelDateRangeError(from, to);
  if (error) {
    return { from, to, error, days: [], totals: { fuelings: 0, litres: 0, spend: 0 } };
  }
  const slices = records.flatMap(fuelIssueSlices).filter((slice) => slice.date >= from && slice.date <= to);
  const byDay = new Map<string, FuelIssueSlice[]>();
  for (const slice of slices) {
    const list = byDay.get(slice.date) ?? [];
    list.push(slice);
    byDay.set(slice.date, list);
  }
  const days = fuelEachDay(from, to).reverse().map((date) => {
    const daySlices = byDay.get(date) ?? [];
    const summary = sliceSummary(daySlices);
    const row: FuelDailyRow = { date, label: fuelDayLabel(date), fuelings: summary.fuelings, litres: summary.litres, spend: summary.spend };
    if (includeProfit) {
      const profit = fuelProfitFromSlices(daySlices);
      row.profit = profit.profit;
      row.margin = profit.margin;
      row.unpricedLitres = profit.unpricedLitres;
      row.profitIncomplete = profit.profitIncomplete;
    }
    return row;
  });
  const range = sliceSummary(slices);
  const totals: FuelDailyTotals["totals"] = {
    fuelings: days.reduce((sum, day) => sum + day.fuelings, 0),
    litres: range.litres,
    spend: range.spend,
  };
  if (includeProfit) {
    const profit = fuelProfitFromSlices(slices);
    totals.profit = profit.profit;
    totals.margin = profit.margin;
    totals.unpricedLitres = profit.unpricedLitres;
    totals.profitIncomplete = profit.profitIncomplete;
    totals.pricedLitres = profit.pricedLitres;
  }
  return { from, to, error: null, days, totals };
}

export function stripFuelProfitFields<T extends Record<string, unknown>>(row: T): Omit<T, "profit" | "margin" | "unpricedLitres" | "profitIncomplete" | "pricedLitres" | "buyingPricePerLitre"> {
  const { profit: _profit, margin: _margin, unpricedLitres: _unpriced, profitIncomplete: _incomplete, pricedLitres: _priced, buyingPricePerLitre: _buying, ...rest } = row;
  return rest;
}

export function fuelAnalyticsForViewer(analytics: ReturnType<typeof fuelConsumptionAnalytics>, seeProfit: boolean) {
  if (seeProfit) return analytics;
  return {
    ...stripFuelProfitFields(analytics as unknown as Record<string, unknown>),
    weeks: analytics.weeks.map((week) => stripFuelProfitFields(week as unknown as Record<string, unknown>)),
    companies: analytics.companies.map((company) => stripFuelProfitFields(company as unknown as Record<string, unknown>)),
  };
}

export function fuelDailyTotalsForViewer(report: FuelDailyTotals, seeProfit: boolean): FuelDailyTotals {
  if (seeProfit) return report;
  return {
    ...report,
    days: report.days.map((day) => stripFuelProfitFields(day as unknown as Record<string, unknown>) as FuelDailyRow),
    totals: stripFuelProfitFields(report.totals as unknown as Record<string, unknown>) as FuelDailyTotals["totals"],
  };
}

export function fuelConsumptionAnalytics(records: FuelRecordView[], monthKey: string) {
  const scoped = slicesInMonth(records, monthKey);
  const weeks = fuelMonthWeeks(monthKey).map((week) => {
    const rows = scoped.filter((slice) => slice.date >= week.start && slice.date <= week.end);
    const summary = sliceSummary(rows);
    return {
      ...week,
      fuelings: summary.fuelings,
      litres: summary.litres,
      avgLitresPerDay: Math.round((summary.litres / week.days) * 100) / 100,
      spend: summary.spend,
      ...fuelProfitFromSlices(rows),
    };
  });
  const byDay = new Map<string, number>();
  for (const slice of scoped) byDay.set(slice.date, roundFuel((byDay.get(slice.date) || 0) + slice.litres));
  let peakDay: { date: string; litres: number } | null = null;
  for (const [date, litres] of byDay) {
    if (!peakDay || litres > peakDay.litres) peakDay = { date, litres };
  }
  const [year, month] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthSummary = sliceSummary(scoped);
  const companiesMap = new Map<string, FuelIssueSlice[]>();
  for (const slice of scoped) {
    const key = slice.truckCompany.trim() || "No company";
    const list = companiesMap.get(key) ?? [];
    list.push(slice);
    companiesMap.set(key, list);
  }
  const companies = [...companiesMap.entries()]
    .map(([company, rows]) => {
      const summary = sliceSummary(rows);
      return {
        company,
        litres: summary.litres,
        share: monthSummary.litres ? Math.round((summary.litres / monthSummary.litres) * 1000) / 10 : 0,
        fuelings: summary.fuelings,
        spend: summary.spend,
        ...fuelProfitFromSlices(rows),
        weeks: weeks.map((week) => {
          const litres = rows.filter((slice) => slice.date >= week.start && slice.date <= week.end).reduce((sum, slice) => sum + slice.litres, 0);
          return { week: week.week, litres: roundFuel(litres) };
        }),
      };
    })
    .sort((a, b) => a.company.localeCompare(b.company));
  return {
    month: monthKey,
    weeks,
    peakDay,
    dailyAverage: Math.round((monthSummary.litres / daysInMonth) * 100) / 100,
    litres: monthSummary.litres,
    spend: monthSummary.spend,
    ...fuelProfitFromSlices(scoped),
    companies,
    maxWeekLitres: Math.max(0, ...weeks.map((week) => week.litres)),
  };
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
