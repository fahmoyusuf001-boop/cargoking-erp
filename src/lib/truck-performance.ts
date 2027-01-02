import { addDays, daysBetween, isoDate } from "@/lib/dates";
import { ownerKey } from "@/lib/transport";

export const DELAY_DAYS = 2;
export const WORST_TRIP_LIMIT = 8;

export const DELAY_REASONS = [
  { key: "CLIENT_OFFLOAD", label: "Client delayed offloading" },
  { key: "MECHANICAL", label: "Mechanical / Breakdown" },
  { key: "PORT", label: "Port / Congestion" },
  { key: "DRIVER_OTHER", label: "Driver / Other" },
] as const;

export type FleetCompany = "CARGOKING" | "NEXUS";
export type DelayKind = "OPEN_TRIP" | "IDLE";

const CARGOKING_NAMES = new Set(["cargoking", "cargoking express", "cargoking express ltd", "cargoking express limited"]);

/** Cargoking and Nexus only. OTHER stays out, even when the typed owner name looks similar. */
export function fleetCompany(truck: { ownerCompany?: string | null; ownFleet?: boolean | null; transporterName?: string | null; ownerName?: string | null; ownerOther?: string | null }): FleetCompany | null {
  const company = (truck.ownerCompany || "").trim().toUpperCase();
  if (company === "OTHER") return null;
  if (company === "CARGOKING") return "CARGOKING";
  if (company === "NEXUS") return "NEXUS";
  if (truck.ownFleet) return "CARGOKING";
  const name = ownerKey(truck.transporterName || truck.ownerName || "");
  if (CARGOKING_NAMES.has(name)) return "CARGOKING";
  if (name === "nexus") return "NEXUS";
  return null;
}

export function fleetCompanyLabel(company: FleetCompany): string {
  return company === "CARGOKING" ? "Cargoking Express Ltd" : "Nexus";
}

export function plateKey(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, "").toUpperCase();
}

export function truckPlateMatches(registration: string | null | undefined, query: string): boolean {
  const needle = plateKey(query);
  if (!needle) return false;
  return plateKey(registration).includes(needle);
}

export function tripRecordedDay(trip: { recordedAt?: Date | string | null; loadingDate?: Date | string | null }): string | null {
  return isoDate(trip.recordedAt) || isoDate(trip.loadingDate);
}

export function tripClosedDay(trip: { closedAt?: Date | string | null; loadingDate?: Date | string | null; recordedAt?: Date | string | null }): string | null {
  return isoDate(trip.closedAt) || isoDate(trip.loadingDate) || isoDate(trip.recordedAt);
}

export function delayDays(fromDay: string | null, today: string): number {
  if (!fromDay) return 0;
  return Math.max(0, daysBetween(fromDay, today));
}

export function isDelayedDays(days: number): boolean {
  return days > DELAY_DAYS;
}

export function delayReasonIssue(input: { reasonType?: string; mechanicalDuration?: string; clientCharged?: string; clientChargeAmount?: string }): string | null {
  const reason = (input.reasonType || "").trim();
  if (!DELAY_REASONS.some((item) => item.key === reason)) return "Choose a delay reason";
  if (reason === "MECHANICAL" && !(input.mechanicalDuration || "").trim()) return "Enter how long the mechanical delay lasted";
  if (reason === "CLIENT_OFFLOAD") {
    const charged = (input.clientCharged || "").trim().toLowerCase();
    if (charged !== "yes" && charged !== "no") return "Say whether the client was charged";
    const amount = (input.clientChargeAmount || "").trim();
    if (amount && (!Number.isFinite(Number(amount)) || Number(amount) < 0)) return "Charge amount must be zero or more";
  }
  return null;
}

export function delayReasonLabel(reasonType: string): string {
  return DELAY_REASONS.find((item) => item.key === reasonType)?.label || reasonType;
}

/** Monday of the Nairobi week that contains this day. */
export function weekStart(day: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00.000Z`);
  const weekday = date.getUTCDay();
  const back = weekday === 0 ? 6 : weekday - 1;
  return addDays(day.slice(0, 10), -back);
}

export function weekEnd(day: string): string {
  return addDays(weekStart(day), 6);
}

export type PerformanceTrip = {
  id: string;
  truckId: string | null;
  loadingDate: string | null;
  container: string;
  client: string;
  open: boolean;
};

export function tripsInRange(trips: PerformanceTrip[], from: string, to: string): PerformanceTrip[] {
  return trips.filter((trip) => trip.loadingDate && trip.loadingDate >= from && trip.loadingDate <= to);
}

export function truckTripCount(trips: PerformanceTrip[], truckId: string, from: string, to: string): number {
  return tripsInRange(trips, from, to).filter((trip) => trip.truckId === truckId).length;
}

export function worstPerformers<T extends { id: string }>(trucks: T[], trips: PerformanceTrip[], from: string, to: string): { truck: T; trips: number }[] {
  return trucks
    .map((truck) => ({ truck, trips: truckTripCount(trips, truck.id, from, to) }))
    .filter((row) => row.trips < WORST_TRIP_LIMIT)
    .sort((a, b) => a.trips - b.trips);
}
