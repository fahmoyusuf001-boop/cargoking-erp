import { canonicalOwnerKey } from "@/lib/truck-registry";
import { ownerKey, storeOwnerName } from "@/lib/transport";

export const DRIVER_MILEAGE_AMOUNTS = [10000, 15000, 20000, 25000] as const;
export type DriverMileageAmount = (typeof DRIVER_MILEAGE_AMOUNTS)[number];

export const DRIVER_MILEAGE_AMOUNT_REQUIRED = "Pick a Driver Mileage amount: 10,000, 15,000, 20,000 or 25,000.";
export const DRIVER_MILEAGE_AMOUNT_INVALID = "Driver Mileage amount must be 10,000, 15,000, 20,000 or 25,000.";
export const DRIVER_MILEAGE_LOCKED = "Driver Mileage is locked to Yes for this owner. Pick an amount. Staff cannot choose No.";
export const DRIVER_MILEAGE_CHOICE_REQUIRED = "Choose Driver Mileage Yes or No.";

/** Seeded lock names. Matching uses ownerKey, so case and punctuation do not matter. */
export const DEFAULT_DRIVER_MILEAGE_LOCKS: { nameKey: string; label: string }[] = [
  { nameKey: "cargoking", label: "CARGOKING" },
  { nameKey: "cargoking express ltd", label: "CARGOKING EXPRESS LTD" },
  { nameKey: "nexus", label: "NEXUS" },
  { nameKey: "yusuf abdullahi nexus", label: "YUSUF ABDULLAHI NEXUS" },
  { nameKey: "yusuf nexus", label: "YUSUF/NEXUS" },
  { nameKey: "anzal", label: "ANZAL" },
  { nameKey: "anzal cking", label: "ANZAL CKING" },
  { nameKey: "maryam", label: "MARYAM" },
  { nameKey: "maryam cking", label: "MARYAM CKING" },
  { nameKey: "meryam", label: "MERYAM" },
  { nameKey: "meryam cking", label: "MERYAM CKING" },
  { nameKey: "suleiman abdi", label: "SULEIMAN ABDI" },
  { nameKey: "adan reys", label: "ADAN REYS" },
];

export type MileageTruck = {
  ownerCompany?: string | null;
  ownerName?: string | null;
  ownerOther?: string | null;
  truckCompany?: string | null;
  transporterName?: string | null;
};

export type MileageLock = { nameKey: string; label?: string };

export function mileageLockKey(name: string | null | undefined): string {
  const canonical = canonicalOwnerKey(name);
  if (canonical === "cargoking" || canonical === "nexus") return canonical;
  return ownerKey(name);
}

export function mileageLockLabel(name: string | null | undefined): string {
  return storeOwnerName(name);
}

function lockKeySet(locks: Iterable<MileageLock | string>): Set<string> {
  const keys = new Set<string>();
  for (const lock of locks) {
    const raw = typeof lock === "string" ? lock : lock.nameKey;
    const key = mileageLockKey(raw) || ownerKey(raw);
    if (key) keys.add(key);
  }
  return keys;
}

/** A truck is locked when any stored owner/company field matches a locked name. */
export function truckMileageLocked(truck: MileageTruck | null | undefined, locks: Iterable<MileageLock | string>): boolean {
  if (!truck) return false;
  const keys = lockKeySet(locks);
  if (!keys.size) return false;
  const fields = [truck.ownerCompany, truck.ownerName, truck.ownerOther, truck.truckCompany, truck.transporterName];
  const company = (truck.ownerCompany || "").trim().toUpperCase();
  if (company === "CARGOKING") fields.push("CARGOKING");
  if (company === "NEXUS") fields.push("NEXUS");
  return fields.some((field) => {
    const key = mileageLockKey(field);
    return Boolean(key) && keys.has(key);
  });
}

export function isDriverMileageAmount(value: number): value is DriverMileageAmount {
  return (DRIVER_MILEAGE_AMOUNTS as readonly number[]).includes(value);
}

export function driverMileageAmountIssue(raw: string | null | undefined): string | null {
  const text = (raw || "").trim().replace(/,/g, "");
  if (!text) return DRIVER_MILEAGE_AMOUNT_REQUIRED;
  const value = Number(text);
  if (!Number.isFinite(value) || !isDriverMileageAmount(value)) return DRIVER_MILEAGE_AMOUNT_INVALID;
  return null;
}

export type ParsedDriverMileage = { yes: boolean; amount: number };

/** New trips must choose Yes or No. Yes needs one of the four amounts. Locked owners cannot choose No. */
export function parseRecordedDriverMileage(
  input: { driverMileage?: string | null; driverMileageAmount?: string | null },
  options: { locked: boolean },
): ParsedDriverMileage | { error: string } {
  const choice = (input.driverMileage || "").trim().toLowerCase();
  if (choice !== "yes" && choice !== "no") return { error: DRIVER_MILEAGE_CHOICE_REQUIRED };
  if (options.locked && choice === "no") return { error: DRIVER_MILEAGE_LOCKED };
  if (choice === "no") return { yes: false, amount: 0 };
  const issue = driverMileageAmountIssue(input.driverMileageAmount);
  if (issue) return { error: options.locked && !(input.driverMileageAmount || "").trim() ? DRIVER_MILEAGE_LOCKED : issue };
  return { yes: true, amount: Number(String(input.driverMileageAmount).trim().replace(/,/g, "")) };
}

/**
 * Editing a recorded trip. Omitted fields keep the stored values so a legacy trip
 * can still be corrected for base, extra or fuel. Admins may set No even for a
 * locked owner. Other editors cannot switch a locked Yes trip to No.
 */
export function parseEditedDriverMileage(
  input: { driverMileage?: string | null; driverMileageAmount?: string | null },
  stored: { yes: boolean; amount: number },
  options: { locked: boolean; admin: boolean },
): ParsedDriverMileage | { error: string } {
  const choiceRaw = input.driverMileage;
  const amountRaw = input.driverMileageAmount;
  if (choiceRaw == null && amountRaw == null) return { yes: stored.yes, amount: stored.yes ? stored.amount : 0 };
  const choice = (choiceRaw == null ? (stored.yes ? "yes" : "no") : choiceRaw).trim().toLowerCase();
  if (choice !== "yes" && choice !== "no") return { error: DRIVER_MILEAGE_CHOICE_REQUIRED };
  if (choice === "no") {
    if (options.locked && !options.admin && stored.yes) return { error: DRIVER_MILEAGE_LOCKED };
    return { yes: false, amount: 0 };
  }
  const amountText = amountRaw == null ? (stored.yes ? String(stored.amount) : "") : amountRaw;
  const issue = driverMileageAmountIssue(amountText);
  if (issue) return { error: issue };
  return { yes: true, amount: Number(String(amountText).trim().replace(/,/g, "")) };
}

export function storedDriverMileage(trip: { driverMileage?: boolean | null; driverMileageAmount?: { toString(): string } | number | null }): ParsedDriverMileage {
  const yes = Boolean(trip.driverMileage);
  const amount = yes ? Number(trip.driverMileageAmount || 0) : 0;
  return { yes, amount: Number.isFinite(amount) ? amount : 0 };
}

export function mileageDeduction(trip: { driverMileage?: boolean | null; driverMileageAmount?: { toString(): string } | number | null }): number {
  return storedDriverMileage(trip).amount;
}

export function formatMileageAmount(value: number): string {
  return value.toLocaleString("en-KE");
}
