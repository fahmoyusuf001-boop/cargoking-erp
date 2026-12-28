import { writeAudit } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import { fuelContainerKey } from "@/lib/fuel-records";
import { canDecideTripDelete, canDeleteTrip, canRequestTripDelete, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { truckOwnerName } from "@/lib/transport";
import {
  DUPLICATE_PENDING,
  FUEL_CONFIRM_REQUIRED,
  PAID_TRIP_DELETE_BLOCK,
  TRIP_ALREADY_DELETED,
  fuelIsLinked,
  reasonIssue,
  snapshotTrip,
  tripHasPayment,
} from "@/lib/trip-delete";
import { fuelRecordsForTrip, type FuelLink } from "@/lib/trip-truck-change";
import { OfficeError } from "@/server/office-store";

function text(input: Record<string, string>, key: string): string {
  return String(input[key] ?? "").trim();
}

function yes(value: string | undefined): boolean {
  return value === "yes" || value === "1" || value === "true" || value === "on";
}

const tripInclude = {
  payments: { select: { id: true, amount: true } },
  truck: true,
  driver: true,
  container: { select: { number: true } },
  bl: { select: { id: true, blNumber: true } },
} as const;

type LoadedTrip = NonNullable<Awaited<ReturnType<typeof loadTrip>>>;

async function loadTrip(tripId: string) {
  return prisma.trip.findUnique({ where: { id: tripId }, include: tripInclude });
}

async function fuelLinkForTrip(trip: LoadedTrip): Promise<FuelLink> {
  const records = await prisma.fuelRecord.findMany({
    where: trip.container?.number
      ? { containerKey: fuelContainerKey(trip.container.number) }
      : trip.cargoType === "LOOSE"
        ? { blNumber: trip.bl.blNumber, cargoType: "LOOSE" }
        : { id: "__none__" },
    select: { id: true, containerKey: true, containerNumber: true, blNumber: true, truckNumber: true, truckOwner: true, litres: true },
  });
  const matched = fuelRecordsForTrip(records, {
    containerNumber: trip.container?.number,
    blNumber: trip.bl.blNumber,
    cargoType: trip.cargoType,
  });
  const fuelTotal = Number(trip.fuelTotal || 0);
  const fuelPending = Boolean(trip.fuelPending);
  return {
    linked: fuelIsLinked({ fuelTotal, fuelPending, records: matched }),
    fuelTotal,
    fuelPending,
    records: matched,
  };
}

function tripSummary(trip: LoadedTrip) {
  return snapshotTrip({
    id: trip.id,
    container: trip.container?.number || (trip.cargoType === "LOOSE" ? "Loose Cargo" : ""),
    blNumber: trip.bl.blNumber,
    truckPlate: trip.truck?.registration || "",
    truckOwner: trip.truck ? truckOwnerName(trip.truck) : (trip.outsideTransporter || ""),
    loadedOn: isoDate(trip.loadingDate),
    baseRate: trip.baseRate == null ? null : Number(trip.baseRate),
    fuelTotal: Number(trip.fuelTotal || 0),
  });
}

function assertLiveTrip(trip: LoadedTrip | null): asserts trip is LoadedTrip {
  if (!trip) throw new OfficeError("Trip not found", 404);
  if (trip.deletedAt) throw new OfficeError(TRIP_ALREADY_DELETED, 404);
}

export type TripDeletePreview = {
  tripId: string;
  container: string;
  blNumber: string;
  truckPlate: string;
  truckOwner: string;
  loadedOn: string;
  baseRate: number | null;
  paid: boolean;
  pending: boolean;
  fuel: FuelLink;
};

export async function previewTripDelete(actor: Principal, tripId: string): Promise<TripDeletePreview> {
  if (!canDeleteTrip(actor) && !canRequestTripDelete(actor) && !actor.permissions.TRANSPORT.view) {
    throw new OfficeError("You do not have access to this module", 403);
  }
  const trip = await loadTrip(tripId);
  assertLiveTrip(trip);
  const [fuel, pending] = await Promise.all([
    fuelLinkForTrip(trip),
    prisma.tripDeleteRequest.findFirst({ where: { tripId: trip.id, status: "PENDING" }, select: { id: true } }),
  ]);
  const summary = tripSummary(trip);
  return {
    tripId: trip.id,
    container: summary.container || "—",
    blNumber: summary.blNumber,
    truckPlate: summary.truckPlate,
    truckOwner: summary.truckOwner,
    loadedOn: summary.loadedOn || "—",
    baseRate: summary.baseRate,
    paid: tripHasPayment(trip.payments),
    pending: Boolean(pending),
    fuel,
  };
}

async function applyTripDelete(
  actor: Principal,
  trip: LoadedTrip,
  input: Record<string, string>,
  options: { source: "direct" | "approval"; requestId?: string },
) {
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_DELETE_BLOCK);
  const reason = text(input, "reason");
  const missingReason = reasonIssue(reason);
  if (missingReason) throw new OfficeError(missingReason);
  const fuel = await fuelLinkForTrip(trip);
  if (fuel.linked && !yes(input.confirmFuel)) throw new OfficeError(FUEL_CONFIRM_REQUIRED);
  const before = tripSummary(trip);
  const deletedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: trip.id },
      data: {
        deletedAt,
        deletedById: actor.id,
        deleteReason: reason,
        open: false,
        status: "DELIVERED",
        closedAt: trip.closedAt || deletedAt,
      },
    });
    // FuelRecord is keyed by container, not trip. Keep every pumped litre so Record trip can fetch it again.
    await tx.tripTruckChange.updateMany({
      where: { tripId: trip.id, status: "PENDING" },
      data: { status: "CANCELLED", decidedById: actor.id, decidedAt: deletedAt, decisionNote: "Cancelled because the trip was deleted" },
    });
    if (options.requestId) {
      await tx.tripDeleteRequest.update({
        where: { id: options.requestId },
        data: { status: "APPROVED", decidedById: actor.id, decidedAt: deletedAt, decisionNote: text(input, "decisionNote") },
      });
    } else {
      await tx.tripDeleteRequest.updateMany({
        where: { tripId: trip.id, status: "PENDING" },
        data: { status: "CANCELLED", decidedById: actor.id, decidedAt: deletedAt, decisionNote: "Superseded by a direct Admin trip delete" },
      });
    }
  });
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "Trip",
    entityId: trip.id,
    blId: trip.blId,
    module: "TRANSPORT",
    summary: `Deleted unpaid trip ${before.container || before.blNumber} on ${before.truckPlate || "no truck"} (${before.truckOwner || "no owner"}). Reason: ${reason}${fuel.linked ? ". Linked fuel records were kept for the container." : ""}`,
    before,
    after: { deletedAt: deletedAt.toISOString(), reason, source: options.source, requestId: options.requestId || null, fuelKept: fuel.linked },
  });
  const { syncTransportAlerts } = await import("@/server/transport-store");
  await syncTransportAlerts();
  return { deleted: true as const, fuelKept: fuel.linked };
}

export async function deleteTrip(actor: Principal, input: Record<string, string>) {
  if (!canDeleteTrip(actor)) throw new OfficeError("Only Admin, Super Admin or Owner can delete a trip", 403);
  const trip = await loadTrip(text(input, "tripId"));
  assertLiveTrip(trip);
  return applyTripDelete(actor, trip, input, { source: "direct" });
}

export async function requestTripDelete(actor: Principal, input: Record<string, string>) {
  if (!canRequestTripDelete(actor)) throw new OfficeError("Only Transport staff can request a trip delete. Admin can delete the trip directly.", 403);
  const trip = await loadTrip(text(input, "tripId"));
  assertLiveTrip(trip);
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_DELETE_BLOCK);
  const reason = text(input, "reason");
  const missingReason = reasonIssue(reason);
  if (missingReason) throw new OfficeError(missingReason);
  const waiting = await prisma.tripDeleteRequest.findFirst({ where: { tripId: trip.id, status: "PENDING" }, select: { id: true } });
  if (waiting) throw new OfficeError(DUPLICATE_PENDING);
  const fuel = await fuelLinkForTrip(trip);
  const summary = tripSummary(trip);
  const saved = await prisma.tripDeleteRequest.create({
    data: {
      tripId: trip.id,
      container: summary.container,
      blNumber: summary.blNumber,
      truckPlate: summary.truckPlate,
      truckOwner: summary.truckOwner,
      loadedOn: summary.loadedOn,
      baseRate: summary.baseRate,
      fuelTotal: summary.fuelTotal,
      fuelLinked: fuel.linked,
      reason,
      requestedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "TripDeleteRequest",
    entityId: saved.id,
    blId: trip.blId,
    module: "TRANSPORT",
    summary: `Trip delete requested for ${summary.container || summary.blNumber} on ${summary.truckPlate || "no truck"}. Reason: ${reason}`,
    before: summary,
    after: { requestId: saved.id, reason, fuelLinked: fuel.linked },
  });
  return saved;
}

export async function countPendingTripDeletes(): Promise<number> {
  return prisma.tripDeleteRequest.count({ where: { status: "PENDING" } });
}

export async function pendingTripDeleteIds(tripIds: string[]): Promise<Set<string>> {
  if (!tripIds.length) return new Set();
  const rows = await prisma.tripDeleteRequest.findMany({
    where: { tripId: { in: tripIds }, status: "PENDING" },
    select: { tripId: true },
  });
  return new Set(rows.map((row) => row.tripId));
}

export async function listPendingTripDeletes() {
  const rows = await prisma.tripDeleteRequest.findMany({
    where: { status: "PENDING" },
    include: {
      requestedBy: { select: { name: true } },
      trip: { include: { container: { select: { number: true } }, bl: { select: { blNumber: true, id: true } }, truck: true, payments: { select: { id: true } } } },
    },
    orderBy: { requestedAt: "asc" },
  });
  const detailed = [];
  for (const row of rows) {
    const fuel = row.trip.deletedAt ? { linked: row.fuelLinked, fuelTotal: Number(row.fuelTotal || 0), fuelPending: false, records: [] } : await fuelLinkForTrip(row.trip as LoadedTrip);
    detailed.push({
      id: row.id,
      tripId: row.tripId,
      container: row.container || row.trip.container?.number || (row.trip.cargoType === "LOOSE" ? "Loose Cargo" : "—"),
      blNumber: row.blNumber || row.trip.bl.blNumber,
      truckPlate: row.truckPlate || row.trip.truck?.registration || "",
      truckOwner: row.truckOwner || (row.trip.truck ? truckOwnerName(row.trip.truck) : ""),
      loadedOn: row.loadedOn || isoDate(row.trip.loadingDate) || "—",
      baseRate: row.baseRate == null ? null : Number(row.baseRate),
      fuel,
      requester: row.requestedBy.name,
      requestedAt: row.requestedAt,
      reason: row.reason,
      paid: tripHasPayment(row.trip.payments),
      deleted: Boolean(row.trip.deletedAt),
    });
  }
  return detailed;
}

export async function decideTripDelete(actor: Principal, input: Record<string, string>) {
  if (!canDecideTripDelete(actor)) throw new OfficeError("Only Admin, Super Admin or Owner can approve or reject a trip delete", 403);
  const decision = text(input, "decision").toUpperCase();
  if (decision !== "APPROVE" && decision !== "REJECT") throw new OfficeError("Choose Approve or Reject");
  const request = await prisma.tripDeleteRequest.findUnique({ where: { id: text(input, "requestId") } });
  if (!request || request.status !== "PENDING") throw new OfficeError("That trip delete is no longer waiting", 404);
  const trip = await loadTrip(request.tripId);
  if (!trip) throw new OfficeError("Trip not found", 404);
  if (decision === "REJECT") {
    const note = text(input, "decisionNote") || text(input, "reason");
    await prisma.tripDeleteRequest.update({
      where: { id: request.id },
      data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
    });
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "TripDeleteRequest",
      entityId: request.id,
      blId: trip.blId,
      module: "TRANSPORT",
      summary: `Rejected trip delete on ${trip.container?.number || trip.bl.blNumber}. ${note ? `Note: ${note}` : "No rejection note."}`,
      before: { status: "PENDING", container: request.container, reason: request.reason },
      after: { status: "REJECTED", decisionNote: note },
    });
    return { status: "REJECTED" as const };
  }
  if (trip.deletedAt) throw new OfficeError(TRIP_ALREADY_DELETED);
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_DELETE_BLOCK);
  await applyTripDelete(actor, trip, {
    ...input,
    tripId: trip.id,
    reason: request.reason,
  }, { source: "approval", requestId: request.id });
  return { status: "APPROVED" as const };
}
