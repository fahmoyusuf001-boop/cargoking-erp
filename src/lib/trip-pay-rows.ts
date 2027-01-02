import { isNairobiDestination } from "@/lib/transport";
import type { PayableTrip } from "@/components/trip-pay";

type TripRow = {
  id: string;
  date: string | null;
  container: string;
  specialTag?: string | null;
  rateNote?: string | null;
  cargoType: string;
  blNumber: string;
  containerBadge?: string;
  client: string;
  destination: string;
  truckLabel: string;
  base: number;
  overridden?: boolean;
  extra: number;
  fuel: number;
  driverMileage?: boolean;
  driverMileageAmount?: number;
  mileageLocked?: boolean;
  fuelPending?: unknown;
  containerId?: string | null;
  eirAttached?: boolean;
  net: number;
  due: string | null;
  paid: boolean;
  hasPayment?: boolean;
  open: boolean;
  blId: string;
  truck: string;
  fuelPaid?: boolean;
  fuelLitres?: number | null;
  fuelPrice?: number | null;
  pumpFuelBlock?: string;
};

export function payableTripRows(
  rows: TripRow[],
  extras: {
    fuelBadge: (container: string, cargoType: string) => string;
    pumpBlock: (row: TripRow & { fuelPaid?: boolean; fuelLitres?: number | null; fuelPrice?: number | null; pumpFuelBlock?: string; truck: string }) => string;
    alertBl: Set<string | null>;
    pending: Set<string>;
    pendingDelete?: Set<string>;
  },
): PayableTrip[] {
  return rows.map((row) => ({
    id: row.id,
    date: row.date || "—",
    container: row.container,
    specialTag: row.specialTag,
    rateNote: row.rateNote,
    cargoType: row.cargoType,
    fuelBadge: extras.fuelBadge(row.container, row.cargoType),
    pumpFuelBlock: extras.pumpBlock(row),
    blNumber: row.blNumber,
    containerBadge: row.containerBadge,
    client: row.client,
    destination: row.destination,
    truckLabel: row.truckLabel,
    base: row.base,
    overridden: row.overridden,
    extra: row.extra,
    fuel: row.fuel,
    driverMileage: Boolean(row.driverMileage),
    driverMileageAmount: Number(row.driverMileageAmount || 0),
    mileageLocked: Boolean(row.mileageLocked),
    fuelPending: Boolean(row.fuelPending),
    nairobi: isNairobiDestination(row.destination),
    containerId: row.containerId,
    eirAttached: row.eirAttached,
    net: row.net,
    due: row.due || "—",
    paid: row.paid,
    hasPayment: row.hasPayment,
    pendingTruckChange: extras.pending.has(row.id),
    pendingTripDelete: Boolean(extras.pendingDelete?.has(row.id)),
    open: row.open,
    alert: extras.alertBl.has(row.blId),
  }));
}
