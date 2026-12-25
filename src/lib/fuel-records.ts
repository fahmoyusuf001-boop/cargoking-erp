import { nairobiToday } from "@/lib/dates";
import { normaliseContainer } from "@/lib/transport";

export const EPRA_PRICE_EXPIRED = "Pump price expired — please follow up with Admin to update the latest EPRA price.";
export const TRUCK_NOT_REGISTERED = "Truck is not registered — no fuel allowed for unregistered trucks.";
export const TRUCK_NOT_REGISTERED_NOTICE = "Truck not registered — no fuel allowed until office registers this truck.";

export function normaliseTruckNumber(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}

export function truckPlateKey(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function truckFuelDetails(truck: { ownerName?: string | null; truckCompany?: string | null; status?: string | null }): { owner: string; company: string } | null {
  const status = (truck.status || "").toUpperCase();
  if (status === "INACTIVE" || status === "RETIRED") return null;
  const owner = (truck.ownerName || "").trim();
  const company = (truck.truckCompany || "").trim();
  if (!owner || !company) return null;
  return { owner, company };
}
export const FUEL_COMPANY_DEFAULTS = ["Cargoking Express Limited", "BSH Logistics"];

export type FuelRecordView = {
  id: string;
  fuelingDate: string;
  truckNumber: string;
  truckOwner: string;
  truckCompany: string;
  containerNumber: string;
  containerKey: string;
  blNumber: string;
  consignee: string;
  litres: number;
  pricePerLitre: number;
  totalCost: number;
  givenBy: string;
  approvedBy: string;
};

export type EpraPriceRow = {
  pricePerLitre: number;
  cycleStart: string;
  confirmedAt: string;
  updatedByName: string;
};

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

export function fuelMonthSummary(records: FuelRecordView[]) {
  return {
    fuelings: records.length,
    litres: Math.round(records.reduce((sum, row) => sum + row.litres, 0) * 100) / 100,
    spend: Math.round(records.reduce((sum, row) => sum + row.totalCost, 0) * 100) / 100,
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

export function priorFuelWarning(records: { fuelingDate: string; litres: number }[]): string | null {
  if (!records.length) return null;
  const latest = [...records].sort((a, b) => b.fuelingDate.localeCompare(a.fuelingDate))[0];
  return `This container already has a fuel record on ${latest.fuelingDate.split("-").reverse().join("/")} for ${latest.litres} L. Confirm only if this is a second issue or top-up.`;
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
  litres?: string | number;
  pricePerLitre?: string | number;
  givenBy?: string;
  approvedBy?: string;
}): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.fuelingDate || ""))) return "Fueling Date is required.";
  if (!String(input.truckNumber || "").trim()) return "Truck Number is required.";
  if (!String(input.truckOwner || "").trim()) return "Truck Owner is required.";
  if (!String(input.truckCompany || "").trim()) return "Truck Company is required.";
  if (!String(input.containerNumber || "").trim()) return "Container Number is required.";
  const litres = Number(input.litres);
  if (!Number.isFinite(litres) || litres <= 0) return "Number of Litres must be greater than zero.";
  const price = Number(input.pricePerLitre);
  if (!Number.isFinite(price) || price <= 0) return "Price per Litre is required.";
  if (!String(input.givenBy || "").trim()) return "Given By is required.";
  if (!String(input.approvedBy || "").trim()) return "Approved By is required.";
  return null;
}
