import { fuelIsLinked, tripHasPayment } from "@/lib/trip-truck-change";

export const PAID_TRIP_DELETE_BLOCK = "A paid trip cannot be deleted. Trip deletion is only allowed before any payment is recorded.";
export const FUEL_CONFIRM_REQUIRED = "This trip has linked fuel. Confirm the fuel warning before deleting the trip.";
export const REASON_REQUIRED = "Enter a reason for deleting this trip.";
export const DUPLICATE_PENDING = "A trip delete is already waiting for Admin on this trip.";
export const TRIP_ALREADY_DELETED = "This trip has already been deleted.";

export { fuelIsLinked, tripHasPayment };

export function reasonIssue(reason: string | null | undefined): string | null {
  return (reason || "").trim() ? null : REASON_REQUIRED;
}

export function snapshotTrip(trip: {
  id: string;
  container?: string | null;
  blNumber?: string | null;
  truckPlate?: string | null;
  truckOwner?: string | null;
  loadedOn?: string | null;
  baseRate?: number | null;
  fuelTotal?: number | null;
}) {
  return {
    tripId: trip.id,
    container: trip.container || "",
    blNumber: trip.blNumber || "",
    truckPlate: trip.truckPlate || "",
    truckOwner: trip.truckOwner || "",
    loadedOn: trip.loadedOn || "",
    baseRate: trip.baseRate ?? null,
    fuelTotal: Number(trip.fuelTotal || 0),
  };
}
