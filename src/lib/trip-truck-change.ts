import { fuelContainerKey } from "@/lib/fuel-records";
import { truckOwnerName } from "@/lib/transport";
import { normalizeTruckPlate } from "@/lib/truck-registry";

export const PAID_TRIP_TRUCK_BLOCK = "A paid trip cannot be reassigned. Truck changes are only allowed before any payment is recorded.";
export const FUEL_CONFIRM_REQUIRED = "This trip has linked fuel. Confirm the fuel warning before changing the truck.";
export const OPEN_TRIP_CONFIRM_REQUIRED = "The target truck already has an open trip. Confirm that warning before changing the truck.";
export const REASON_REQUIRED = "Enter a reason for the truck change.";
export const DUPLICATE_PENDING = "A truck change is already waiting for Admin on this trip.";
export const SAME_TRUCK = "Choose a different truck from the one already on this trip.";

export type TruckSide = {
  truckId: string | null;
  plate: string;
  owner: string;
  driverId: string | null;
  driverName: string;
};

export type FieldLoadingSide = {
  plate: string;
  owner: string;
} | null;

export type FuelLink = {
  linked: boolean;
  fuelTotal: number;
  fuelPending: boolean;
  records: { id: string; truckNumber: string; truckOwner: string; litres: number }[];
};

export function tripHasPayment(payments: unknown[] | null | undefined): boolean {
  return Boolean(payments && payments.length > 0);
}

export function fuelIsLinked(input: { fuelTotal?: number | null; fuelPending?: unknown; records?: unknown[] | null }): boolean {
  if (Number(input.fuelTotal || 0) > 0) return true;
  if (input.fuelPending) return true;
  return Boolean(input.records && input.records.length > 0);
}

export function reasonIssue(reason: string | null | undefined): string | null {
  return (reason || "").trim() ? null : REASON_REQUIRED;
}

export function platesMatch(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = normalizeTruckPlate(left);
  const b = normalizeTruckPlate(right);
  return Boolean(a) && a === b;
}

export function fieldLoadingMismatch(currentPlate: string, field: FieldLoadingSide): boolean {
  if (!field?.plate) return false;
  return !platesMatch(currentPlate, field.plate);
}

export function truckSideFrom(input: {
  truckId?: string | null;
  truck?: { id?: string; registration?: string | null; ownerName?: string | null; transporterName?: string | null; ownerCompany?: string | null; ownerOther?: string | null; truckCompany?: string | null } | null;
  driverId?: string | null;
  driver?: { id?: string; name?: string | null } | null;
  outsideTransporter?: string | null;
}): TruckSide {
  const truck = input.truck;
  return {
    truckId: input.truckId || truck?.id || null,
    plate: truck?.registration || "",
    owner: truck ? truckOwnerName(truck) : (input.outsideTransporter || "").trim(),
    driverId: input.driverId || input.driver?.id || null,
    driverName: (input.driver?.name || "").trim(),
  };
}

export function fuelRecordsForTrip(
  records: { id: string; containerKey?: string | null; containerNumber?: string | null; blNumber?: string | null; truckNumber: string; truckOwner: string; litres: { toString(): string } | number }[],
  trip: { containerNumber?: string | null; blNumber?: string | null; cargoType?: string | null },
) {
  const key = fuelContainerKey(trip.containerNumber || "");
  const bl = (trip.blNumber || "").trim().toUpperCase();
  return records.filter((row) => {
    if (key && fuelContainerKey(row.containerKey || row.containerNumber || "") === key) return true;
    if (trip.cargoType === "LOOSE" && bl && (row.blNumber || "").trim().toUpperCase() === bl) return true;
    return false;
  }).map((row) => ({
    id: row.id,
    truckNumber: row.truckNumber,
    truckOwner: row.truckOwner,
    litres: Number(row.litres),
  }));
}

export function snapshotTruck(side: TruckSide) {
  return {
    truckId: side.truckId,
    plate: side.plate,
    owner: side.owner,
    driverId: side.driverId,
    driverName: side.driverName,
  };
}
