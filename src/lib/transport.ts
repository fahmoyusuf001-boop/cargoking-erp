import { addDays, daysBetween } from "@/lib/dates";

export const CONTAINER_MISSING = "Container not recorded on the system, kindly follow up with Updates team.";
export const TRUCK_MISSING = "Truck doesn't exist, please register it";
export const TRUCK_OPEN = "This truck is already on an open trip.";
export const CONTAINER_DUPLICATE = "This container is already on a trip.";
export const EXTRA_CONFIRM = "Confirm the extra transport charge.";
export const PAYMENT_DAYS = 14;
export const LOAD_GAP_DAYS = 3;
export const DETENTION_20_USD = 50;
export const DETENTION_40_USD = 100;
export const DEFAULT_DROP_DAYS = 7;

export const OWNER_COMPANIES = [
  { key: "CARGOKING", label: "Cargoking Express Ltd" },
  { key: "NEXUS", label: "Nexus" },
  { key: "OTHER", label: "Other" },
] as const;

export type OwnerCompany = (typeof OWNER_COMPANIES)[number]["key"];

export function normaliseContainer(value: string): string {
  return value.replace(/[\s-]+/g, "").toUpperCase();
}

export function containerShapeOk(value: string): boolean {
  return /^[A-Z]{4}\d{7}$/.test(normaliseContainer(value));
}

export function paymentDueDate(loadingDate: string): string {
  return addDays(loadingDate.slice(0, 10), PAYMENT_DAYS);
}

export function isNairobiDestination(value: string): boolean {
  return cityKey(value) === "nairobi";
}

/** "nairobi " and "Nairobi" are the same city. */
export function cityKey(name: string | null | undefined): string {
  return (name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function displayCity(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** A published rate was replaced on this trip. A blank list rate is not an override. */
export function rateOverridden(listed: number | null | undefined, entered: number): boolean {
  if (listed == null || !(listed > 0)) return false;
  return moneyRound(listed) !== moneyRound(entered);
}

export function seedRateAmount(key: string): number | null {
  if (key === "nairobi") return 145000;
  if (key === "eldoret") return 280000;
  return null;
}

/** Stored owner and company names are capitals with single spaces. */
export function storeOwnerName(name: string | null | undefined): string {
  return (name || "").trim().replace(/\s+/g, " ").toUpperCase();
}

/** User-facing Cargoking and Nexus spellings collapse to one name. Internal ownerCompany keys stay CARGOKING, NEXUS, or OTHER. */
export function canonicalOwnerCompanyName(name: string | null | undefined): string {
  const stored = storeOwnerName(name);
  if (!stored) return "";
  const key = stored.toLowerCase();
  if (key.includes("cargoking")) return "CARGOKING EXPRESS LTD";
  if (key === "nexus") return "NEXUS";
  return stored;
}

export function ownerLabel(company: string | null | undefined, other?: string | null, fallback?: string | null): string {
  const key = (company || "").toUpperCase();
  if (key === "CARGOKING") return "CARGOKING EXPRESS LTD";
  if (key === "NEXUS") return "NEXUS";
  if (key === "OTHER") return storeOwnerName(other || fallback || "OTHER") || "OTHER";
  return storeOwnerName(fallback || other || "OTHER") || "OTHER";
}

export function ownTruck(company: string | null | undefined): boolean {
  return (company || "").toUpperCase() === "CARGOKING";
}

/** Map an Admin-managed truck company name onto the existing Transport owner keys. */
export function fleetOwnerFromCompany(company: string): { ownerCompany: OwnerCompany; ownerOther: string | null } {
  const key = company.trim().toLowerCase();
  if (key.includes("cargoking")) return { ownerCompany: "CARGOKING", ownerOther: null };
  if (key === "nexus" || key.startsWith("nexus ")) return { ownerCompany: "NEXUS", ownerOther: null };
  return { ownerCompany: "OTHER", ownerOther: storeOwnerName(company) };
}

/** Discount rows match the canonical Cargoking name even when an older spelling is still stored. */
export function discountNameKey(name: string | null | undefined): string {
  const key = ownerKey(canonicalOwnerCompanyName(name) || name);
  if (!key) return "";
  if (key.includes("cargoking")) return "cargoking";
  if (key === "nexus") return "nexus";
  return key;
}

/** Case, spacing, and trivial punctuation do not make a different owner or company. */
export function ownerKey(name: string | null | undefined): string {
  return storeOwnerName(name)
    .replace(/[.'’`"“”(),/\\_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export type PaidTripGroup = { key: string; owner: string; trips: number; containers: number; paid: number };

/** Group paid trips by transporter, using the same owner key as Monthly Trips. */
export function paidTripGroups(rows: { owner: string; ownerKey?: string; container: string; paidAmount: number }[]): PaidTripGroup[] {
  const groups = new Map<string, PaidTripGroup>();
  for (const row of rows) {
    const key = row.ownerKey || ownerKey(row.owner) || "other";
    const current = groups.get(key) || { key, owner: row.owner, trips: 0, containers: 0, paid: 0 };
    if (current.owner === current.owner.toUpperCase() && row.owner !== row.owner.toUpperCase()) current.owner = row.owner;
    current.trips += 1;
    current.containers += row.container === "—" ? 0 : 1;
    current.paid = Math.round((current.paid + row.paidAmount) * 100) / 100;
    groups.set(key, current);
  }
  return [...groups.values()].sort((a, b) => a.owner.localeCompare(b.owner));
}

export function truckOwnerName(truck: { transporterName?: string | null; ownerCompany?: string | null; ownerOther?: string | null; ownerName?: string | null }): string {
  const named = (truck.transporterName || "").trim().replace(/\s+/g, " ");
  if (named) return named;
  return ownerLabel(truck.ownerCompany, truck.ownerOther, truck.ownerName);
}

export function truckMatchesQuery(truck: { registration?: string | null; transporterName?: string | null; ownerCompany?: string | null; ownerOther?: string | null; ownerName?: string | null }, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (truck.registration || "").toLowerCase().includes(needle) || truckOwnerName(truck).toLowerCase().includes(needle);
}

export type TruckOwnerGroup<T> = { key: string; label: string; trucks: T[]; flatbed: number; skeleton: number };

export function groupTruckOwners<T extends { truckType?: string | null; transporterName?: string | null; ownerCompany?: string | null; ownerOther?: string | null; ownerName?: string | null }>(trucks: T[]): TruckOwnerGroup<T>[] {
  const groups = new Map<string, TruckOwnerGroup<T>>();
  for (const truck of trucks) {
    const label = truckOwnerName(truck);
    const key = ownerKey(label) || "other";
    const group = groups.get(key) || { key, label, trucks: [], flatbed: 0, skeleton: 0 };
    if (label === storeOwnerName(label) && group.label !== storeOwnerName(group.label)) group.label = label;
    else group.label = storeOwnerName(group.label) || group.label;
    const type = (truck.truckType || "").trim().toLowerCase();
    if (type === "flatbed") group.flatbed += 1;
    else if (type === "skeleton") group.skeleton += 1;
    group.trucks.push(truck);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.trucks.length - a.trucks.length || a.label.localeCompare(b.label));
}

export function moneyRound(value: number): number {
  return Math.round(value * 100) / 100;
}

export function fuelCharge(litres: number, price: number): number {
  if (!(litres > 0) || !(price > 0)) return 0;
  return moneyRound(litres * price);
}

export const EMPTY_NOT_RETURNED = "Empty is not returned — EIR must be attached by the Empty Return team before payment.";

/** A container trip cannot be paid or closed until Empty Return has attached the EIR. A trip with no container has no EIR to attach. */
export function eirPaymentIssue(input: { containerId?: string | null; hasEir: boolean; cargoType?: string | null }): string | null {
  if (String(input.cargoType || "").toUpperCase() === "LOOSE") return null;
  if (!input.containerId) return null;
  if (!input.hasEir) return EMPTY_NOT_RETURNED;
  return null;
}

/** Monthly trips column: Empty Return has attached the EIR, or the empty is still out. */
export function emptyReturnLabel(input: { containerId?: string | null; eirAttached: boolean; cargoType?: string | null }): string {
  if (String(input.cargoType || "").toUpperCase() === "LOOSE") return "N/A (Loose Cargo)";
  if (!input.containerId) return "No container";
  return input.eirAttached ? "Returned / EIR attached" : "Not returned / No EIR";
}

export function tripEirReady(input: { containerId?: string | null; eirAttached?: boolean; cargoType?: string | null }): boolean {
  return eirPaymentIssue({ containerId: input.containerId, hasEir: Boolean(input.eirAttached), cargoType: input.cargoType }) == null;
}

/** Base, extra and fuel must be zero or more before a trip is paid. */
export function tripAmountIssue(input: { base: string; extra: string; fuel: string; nairobi?: boolean }): string | null {
  const fields = [
    ["Base", input.base],
    ["Extra", input.extra],
    ["Fuel", input.fuel],
  ] as const;
  for (const [label, raw] of fields) {
    const text = raw.trim();
    if (!text) return `${label} is required`;
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0) return `${label} must be zero or more`;
  }
  if (input.nairobi && Number(input.extra) !== 0) return "Extra stays zero when the destination is Nairobi";
  return null;
}

/** Net owed = base + extra − fuel − driver mileage − already paid. Never negative. A new payment is always this full figure; `paid` only covers a settlement already on the trip. */
export function netOwed(input: { base: number; extra: number; fuel: number; mileage?: number; paid?: number }): number {
  const raw = (Number(input.base) || 0) + (Number(input.extra) || 0) - (Number(input.fuel) || 0) - (Number(input.mileage) || 0) - (Number(input.paid) || 0);
  return Math.max(0, moneyRound(raw));
}

export const PAYMENT_MODES = ["CASH", "CHEQUE", "ONLINE"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export function paymentModeLabel(mode: string): string {
  if (mode === "CASH") return "Cash";
  if (mode === "CHEQUE") return "Cheque";
  if (mode === "ONLINE") return "Online";
  return mode;
}

/** A payment is the full net owed. Any other figure is rejected. */
export function fullPaymentIssue(claimed: number, expected: number): string | null {
  if (!Number.isFinite(claimed) || moneyRound(claimed) !== moneyRound(expected)) return "A trip is paid in full. The amount cannot be changed.";
  return null;
}

export function paymentProofIssues(input: { mode: string; chequeNumber?: string | null; confirmation?: string | null; hasProof?: boolean }): string[] {
  const mode = (input.mode || "").toUpperCase();
  if (mode !== "CASH" && mode !== "CHEQUE" && mode !== "ONLINE") return ["Choose Cash, Cheque or Online"];
  if (mode === "CASH" && !input.hasProof) return ["Withdrawal proof is required for cash"];
  if (mode === "CHEQUE" && !(input.chequeNumber || "").trim()) return ["Cheque number is required"];
  if (mode === "ONLINE" && !(input.confirmation || "").trim() && !input.hasProof) return ["Paste the confirmation message or upload a screenshot"];
  return [];
}

export function tripNet(input: { own?: boolean; base: number; payableExtra: number; fuel: number; mileage?: number; paid?: number }): number {
  return netOwed({ base: input.base, extra: input.payableExtra, fuel: input.fuel, mileage: input.mileage, paid: input.paid });
}

export type DestinationCharge = { client: string; destination: string; amount: number; container: string };

export function destinationSuggestions(rows: DestinationCharge[], destination: string, client: string): { rows: DestinationCharge[]; prefill: number | null } {
  const key = destination.trim().toUpperCase();
  const matched = rows.filter((row) => row.destination.trim().toUpperCase() === key && row.amount > 0);
  const same = matched.filter((row) => row.client === client);
  const others = matched.filter((row) => row.client !== client);
  const ordered = [...same, ...others];
  return { rows: ordered, prefill: ordered[0]?.amount ?? null };
}

export function loadingProgress(loaded: number, total: number): string {
  return `${loaded} of ${total} loaded`;
}

export function returnProgress(returned: number, total: number): string {
  return `${returned} of ${total} returned`;
}

export function transportGapMessage(input: { consignee: string; blNumber: string; size: string; total: number; loaded: number; days: number }): string | null {
  if (input.loaded <= 0 || input.loaded >= input.total || input.days < LOAD_GAP_DAYS) return null;
  const waiting = input.total - input.loaded;
  const size = input.size.trim() || "containers";
  return `${input.consignee}, BL ${input.blNumber}, ${input.total}×${size}: ${input.loaded} loaded, ${waiting} not loaded for ${input.days} days`;
}

export function guaranteeTone(daysLeft: number): "green" | "amber" | "red" {
  if (daysLeft >= 5) return "green";
  if (daysLeft >= 1) return "amber";
  return "red";
}

export function detentionDailyUsd(size: string): number {
  return /20/.test(size) && !/40/.test(size) ? DETENTION_20_USD : DETENTION_40_USD;
}

export function detentionBill(input: { size: string; loadingDate: string; today: string; dropped: boolean; freeDays: number }): { days: number; rate: number; total: number } | null {
  if (input.dropped || !input.loadingDate) return null;
  const overdue = daysBetween(input.loadingDate, input.today) - input.freeDays;
  if (overdue <= 0) return null;
  const rate = detentionDailyUsd(input.size);
  return { days: overdue, rate, total: overdue * rate };
}

export function detentionBanner(input: { container: string; client: string; size: string; days: number; rate: number; total: number }): string {
  return `⚠️ ${input.container} (${input.client}) is being charged USD ${input.rate}/day as of today – ${input.days} days overdue, USD ${input.total} so far and growing. Return this container now.`;
}

export function smsDue(lastSent: string | null, today: string): boolean {
  if (!lastSent) return true;
  return daysBetween(lastSent, today) >= 2;
}
