import { writeAudit } from "@/lib/audit";
import { fuelContainerKey } from "@/lib/fuel-records";
import { canChangeTripTruck, canDecideTripTruckChange, canRequestTripTruckChange, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { ACTIVE_TRIP } from "@/lib/active-trip";
import { canonicalOwnerCompanyName, netOwed, storeOwnerName, truckOwnerName } from "@/lib/transport";
import { parseRecordedDriverMileage, storedDriverMileage, truckMileageLocked } from "@/lib/driver-mileage";
import { driverMileageLockKeys } from "@/server/driver-mileage-store";
import {
  DUPLICATE_PENDING,
  FUEL_CONFIRM_REQUIRED,
  OPEN_TRIP_CONFIRM_REQUIRED,
  PAID_TRIP_TRUCK_BLOCK,
  SAME_TRUCK,
  fieldLoadingMismatch,
  fuelIsLinked,
  fuelRecordsForTrip,
  reasonIssue,
  snapshotTruck,
  tripHasPayment,
  truckSideFrom,
  type FieldLoadingSide,
  type FuelLink,
  type TruckSide,
} from "@/lib/trip-truck-change";
import {
  findTruckByPlate,
  normalizeTruckPlate,
  registeredTruckOwner,
  truckOwnerFieldsIssue,
  twoNameIssue,
} from "@/lib/truck-registry";
import { OfficeError } from "@/server/office-store";
import { registerTruck } from "@/server/transport-store";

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
  container: { select: { id: true, number: true } },
  bl: { select: { id: true, blNumber: true } },
} as const;

type LoadedTrip = NonNullable<Awaited<ReturnType<typeof loadTrip>>>;

async function loadTrip(tripId: string) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: tripInclude });
  if (trip?.deletedAt) return null;
  return trip;
}

async function fieldLoadingForTrip(trip: { blId: string; container?: { number: string } | null; cargoType?: string | null }): Promise<FieldLoadingSide> {
  const loads = await prisma.fieldLoading.findMany({
    where: { blId: trip.blId },
    include: { lines: true },
    orderBy: { confirmedAt: "desc" },
  });
  if (!loads.length) return null;
  const box = fuelContainerKey(trip.container?.number || "");
  if (box) {
    for (const load of loads) {
      const line = load.lines.find((item) => fuelContainerKey(item.containerNumber) === box);
      if (line) return { plate: line.plate || "", owner: line.ownerName || "" };
    }
  }
  const first = loads[0];
  if (first.lines[0]) return { plate: first.lines[0].plate || first.trucks || "", owner: first.lines[0].ownerName || "" };
  if (first.trucks) return { plate: first.trucks, owner: first.transportCompany || "" };
  return null;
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

async function openTripOnTruck(truckId: string, exceptTripId: string) {
  return prisma.trip.findFirst({
    where: { truckId, open: true, id: { not: exceptTripId }, ...ACTIVE_TRIP },
    include: { container: { select: { number: true } }, bl: { select: { blNumber: true } } },
  });
}

function currentSide(trip: LoadedTrip): TruckSide {
  return truckSideFrom({
    truckId: trip.truckId,
    truck: trip.truck,
    driverId: trip.driverId,
    driver: trip.driver,
    outsideTransporter: trip.outsideTransporter,
  });
}

async function resolveDriver(trip: LoadedTrip, target: { driverId: string | null }, input: Record<string, string>) {
  const mode = text(input, "driverMode") || "new-truck";
  if (mode === "clear") return { driverId: null as string | null, driverName: "" };
  if (mode === "keep") return { driverId: trip.driverId, driverName: trip.driver?.name || "" };
  if (mode === "pick") {
    const driverId = text(input, "driverId");
    if (!driverId) throw new OfficeError("Choose a driver, or clear the driver");
    const driver = await prisma.driver.findUnique({ where: { id: driverId } });
    if (!driver) throw new OfficeError("That driver was not found", 404);
    return { driverId: driver.id, driverName: driver.name };
  }
  if (!target.driverId) return { driverId: null as string | null, driverName: "" };
  const driver = await prisma.driver.findUnique({ where: { id: target.driverId } });
  return { driverId: target.driverId, driverName: driver?.name || "" };
}

async function resolveTargetTruck(actor: Principal, input: Record<string, string>, options: { register: boolean; skipSimilar?: boolean }) {
  const truckId = text(input, "truckId") || text(input, "proposedTruckId");
  if (truckId) {
    const truck = await prisma.truck.findUnique({ where: { id: truckId }, include: { driver: true } });
    if (!truck) throw new OfficeError("That truck was not found", 404);
    if ((truck.status || "").toUpperCase() === "INACTIVE") throw new OfficeError("That truck is inactive");
    return truck;
  }
  const plate = normalizeTruckPlate(text(input, "plate") || text(input, "proposedPlate") || text(input, "truckNumber"));
  if (!plate) throw new OfficeError("Choose a registered truck or enter a new plate");
  const fleet = await prisma.truck.findMany({
    select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true, driverId: true, status: true },
  });
  const existing = findTruckByPlate(fleet, plate);
  if (existing) {
    const truck = await prisma.truck.findUnique({ where: { id: existing.id }, include: { driver: true } });
    if (!truck) throw new OfficeError("That truck was not found", 404);
    return truck;
  }
  const ownerName = canonicalOwnerCompanyName(text(input, "ownerName") || text(input, "proposedOwner"));
  const ownerIssue = twoNameIssue(ownerName, { required: true, allowBuiltIn: true });
  if (ownerIssue) throw new OfficeError(ownerIssue);
  const truckCompany = canonicalOwnerCompanyName(text(input, "truckCompany") || text(input, "proposedCompany") || ownerName);
  const namesIssue = truckOwnerFieldsIssue({ ownerName, truckCompany, transporterName: ownerName, ownerOther: truckCompany });
  if (namesIssue) throw new OfficeError(namesIssue);
  if (!options.register) {
    return {
      id: "",
      registration: plate,
      ownerName,
      truckCompany,
      transporterName: ownerName,
      ownerCompany: null,
      ownerOther: truckCompany,
      driverId: null,
      driver: null,
      status: "AVAILABLE",
    };
  }
  const phone = text(input, "ownerPhone") || text(input, "proposedPhone");
  if (!phone) throw new OfficeError("Owner phone is required to register a new truck");
  return registerTruck(actor, {
    truckNumber: plate,
    ownerName,
    truckCompany,
    ownerPhone: phone,
    truckType: text(input, "truckType") || "Flatbed",
    confirmSimilar: options.skipSimilar ? "1" : text(input, "confirmSimilar"),
  }).then(async (created) => {
    const truck = await prisma.truck.findUnique({ where: { id: created.id }, include: { driver: true } });
    if (!truck) throw new OfficeError("The new truck could not be registered");
    return truck;
  });
}

export type TruckChangePreview = {
  tripId: string;
  container: string;
  blNumber: string;
  paid: boolean;
  pending: boolean;
  current: TruckSide;
  fieldLoading: FieldLoadingSide;
  fieldMismatch: boolean;
  fuel: FuelLink;
  trucks: { id: string; plate: string; owner: string; ownerName: string; driverId: string | null; driverName: string; open: boolean; mileageLocked: boolean }[];
  reservedByName: string;
  allowedTruckOwners: string[];
  drivers: { id: string; name: string }[];
  driverMileage: boolean;
  driverMileageAmount: number;
};

export async function previewTripTruckChange(actor: Principal, tripId: string): Promise<TruckChangePreview> {
  if (!canChangeTripTruck(actor) && !canRequestTripTruckChange(actor) && !actor.permissions.TRANSPORT.view) {
    throw new OfficeError("You do not have access to this module", 403);
  }
  const trip = await loadTrip(tripId);
  if (!trip) throw new OfficeError("Trip not found", 404);
  const [fieldLoading, fuel, pending, trucks, drivers] = await Promise.all([
    fieldLoadingForTrip(trip),
    fuelLinkForTrip(trip),
    prisma.tripTruckChange.findFirst({ where: { tripId: trip.id, status: "PENDING" }, select: { id: true } }),
    prisma.truck.findMany({
      where: { status: { not: "INACTIVE" } },
      include: { driver: true, trips: { where: { open: true, ...ACTIVE_TRIP }, select: { id: true } } },
      orderBy: { registration: "asc" },
    }),
    prisma.driver.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const current = currentSide(trip);
  const locks = await driverMileageLockKeys();
  const storedMileage = storedDriverMileage(trip);
  const { reservationForContainer } = await import("@/server/own-fleet-reserve-truck");
  const { readOwnFleetSettings } = await import("@/server/own-fleet-loads");
  const reservation = trip.container?.id ? await reservationForContainer({ containerId: trip.container.id }) : null;
  const ownFleet = await readOwnFleetSettings();
  return {
    tripId: trip.id,
    container: trip.container?.number || (trip.cargoType === "LOOSE" ? "Loose Cargo" : "—"),
    blNumber: trip.bl.blNumber,
    paid: tripHasPayment(trip.payments),
    pending: Boolean(pending),
    current,
    fieldLoading,
    fieldMismatch: fieldLoadingMismatch(current.plate, fieldLoading),
    fuel,
    trucks: trucks.map((truck) => ({
      id: truck.id,
      plate: truck.registration,
      owner: truckOwnerName(truck),
      ownerName: truck.ownerName || "",
      driverId: truck.driverId,
      driverName: truck.driver?.name || "",
      open: (truck.trips || []).some((row) => row.id !== trip.id),
      mileageLocked: truckMileageLocked(truck, locks),
    })),
    drivers,
    driverMileage: storedMileage.yes,
    driverMileageAmount: storedMileage.amount,
    reservedByName: reservation?.reservedBy.name || "",
    allowedTruckOwners: ownFleet.allowedTruckOwners,
  };
}

async function applyTripTruckChange(
  actor: Principal,
  trip: LoadedTrip,
  input: Record<string, string>,
  options: { source: "direct" | "approval"; requestId?: string },
) {
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_TRUCK_BLOCK);
  const reason = text(input, "reason");
  const missingReason = reasonIssue(reason);
  if (missingReason) throw new OfficeError(missingReason);
  const target = await resolveTargetTruck(actor, input, { register: true, skipSimilar: options.source === "approval" });
  if (!target.id) throw new OfficeError("Choose a registered truck or register a new one");
  if (trip.container?.id) {
    const { assertReservedContainerTruck } = await import("@/server/own-fleet-reserve-truck");
    await assertReservedContainerTruck({ containerId: trip.container.id, truckId: target.id });
  }
  if (trip.truckId && trip.truckId === target.id) throw new OfficeError(SAME_TRUCK);
  if (normalizeTruckPlate(trip.truck?.registration) && normalizeTruckPlate(trip.truck?.registration) === normalizeTruckPlate(target.registration)) {
    throw new OfficeError(SAME_TRUCK);
  }
  const fuel = await fuelLinkForTrip(trip);
  if (fuel.linked && !yes(input.confirmFuel)) throw new OfficeError(FUEL_CONFIRM_REQUIRED);
  const open = await openTripOnTruck(target.id, trip.id);
  if (open && !yes(input.confirmOpenTrip)) {
    throw new OfficeError(`${OPEN_TRIP_CONFIRM_REQUIRED} ${target.registration} is open on ${open.container?.number || open.bl.blNumber}.`);
  }
  const before = currentSide(trip);
  const driver = await resolveDriver(trip, target, input);
  const after: TruckSide = {
    truckId: target.id,
    plate: target.registration,
    owner: truckOwnerName(target),
    driverId: driver.driverId,
    driverName: driver.driverName,
  };
  const updateFuel = fuel.linked && yes(input.updateFuel);
  const locks = await driverMileageLockKeys();
  const locked = truckMileageLocked(target, locks);
  const storedMileage = storedDriverMileage(trip);
  let nextMileage = storedMileage;
  if (locked && !storedMileage.yes) {
    const parsed = parseRecordedDriverMileage({ driverMileage: "yes", driverMileageAmount: text(input, "driverMileageAmount") }, { locked: true });
    if ("error" in parsed) throw new OfficeError("This owner requires Driver Mileage. Pick 10,000, 15,000, 20,000 or 25,000 before changing the truck.");
    nextMileage = parsed;
  }
  const paidAmount = trip.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  await prisma.$transaction(async (tx) => {
    await tx.trip.update({
      where: { id: trip.id },
      data: {
        truckId: target.id,
        driverId: driver.driverId,
        ...(nextMileage.yes !== storedMileage.yes || nextMileage.amount !== storedMileage.amount
          ? {
              driverMileage: nextMileage.yes,
              driverMileageAmount: nextMileage.amount,
              netOwed: netOwed({
                base: Number(trip.baseRate || 0),
                extra: Number(trip.extraTransport || 0),
                fuel: Number(trip.fuelTotal || 0),
                mileage: nextMileage.amount,
                paid: paidAmount,
              }),
            }
          : {}),
      },
    });
    if (updateFuel && fuel.records.length) {
      await tx.fuelRecord.updateMany({
        where: { id: { in: fuel.records.map((row) => row.id) } },
        data: {
          truckId: target.id,
          truckNumber: target.registration,
          truckOwner: after.owner,
          truckCompany: (target.truckCompany || after.owner).trim(),
          updatedByName: actor.name,
        },
      });
    }
    if (options.requestId) {
      await tx.tripTruckChange.update({
        where: { id: options.requestId },
        data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), decisionNote: text(input, "decisionNote") },
      });
    } else {
      await tx.tripTruckChange.updateMany({
        where: { tripId: trip.id, status: "PENDING" },
        data: { status: "CANCELLED", decidedById: actor.id, decidedAt: new Date(), decisionNote: "Superseded by a direct Admin truck change" },
      });
    }
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Trip",
    entityId: trip.id,
    blId: trip.blId,
    module: "TRANSPORT",
    summary: `Changed truck on unpaid trip ${trip.container?.number || trip.bl.blNumber} from ${before.plate || "—"} (${before.owner || "no owner"}) to ${after.plate} (${after.owner || "no owner"}). Driver ${before.driverName || "—"} → ${after.driverName || "cleared"}. Reason: ${reason}${updateFuel ? ". Linked fuel records updated." : fuel.linked ? ". Linked fuel left on the previous truck." : ""}${nextMileage.yes !== storedMileage.yes ? `. Driver Mileage set to ${nextMileage.amount.toLocaleString("en-KE")} for the locked owner.` : ""}`,
    before: snapshotTruck(before),
    after: { ...snapshotTruck(after), reason, updateFuel, source: options.source, requestId: options.requestId || null, openTripConfirmed: Boolean(open), driverMileage: nextMileage.yes, driverMileageAmount: nextMileage.amount },
  });
  return { before, after, fuelUpdated: updateFuel };
}

export async function changeTripTruck(actor: Principal, input: Record<string, string>) {
  if (!canChangeTripTruck(actor)) throw new OfficeError("Only Admin, Super Admin or Owner can change the truck on a trip", 403);
  const trip = await loadTrip(text(input, "tripId"));
  if (!trip) throw new OfficeError("Trip not found", 404);
  return applyTripTruckChange(actor, trip, input, { source: "direct" });
}

export async function requestTripTruckChange(actor: Principal, input: Record<string, string>) {
  if (!canRequestTripTruckChange(actor)) throw new OfficeError("Only Transport staff can request a truck change. Admin can change the truck directly.", 403);
  const trip = await loadTrip(text(input, "tripId"));
  if (!trip) throw new OfficeError("Trip not found", 404);
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_TRUCK_BLOCK);
  const reason = text(input, "reason");
  const missingReason = reasonIssue(reason);
  if (missingReason) throw new OfficeError(missingReason);
  const waiting = await prisma.tripTruckChange.findFirst({ where: { tripId: trip.id, status: "PENDING" }, select: { id: true } });
  if (waiting) throw new OfficeError(DUPLICATE_PENDING);
  const target = await resolveTargetTruck(actor, input, { register: false });
  if (trip.container?.id) {
    const { assertReservedContainerOwner, assertReservedContainerTruck } = await import("@/server/own-fleet-reserve-truck");
    if (target.id) await assertReservedContainerTruck({ containerId: trip.container.id, truckId: target.id });
    else await assertReservedContainerOwner({ containerId: trip.container.id, ownerName: target.ownerName });
  }
  if (!target.id) {
    const { guardSimilarOwnerNames } = await import("@/server/similar-owner-name");
    await guardSimilarOwnerNames(actor, [target.ownerName || "", target.truckCompany || ""].filter(Boolean), text(input, "confirmSimilar") === "1");
  }
  const current = currentSide(trip);
  if (target.id && trip.truckId === target.id) throw new OfficeError(SAME_TRUCK);
  if (current.plate && normalizeTruckPlate(current.plate) === normalizeTruckPlate(target.registration)) throw new OfficeError(SAME_TRUCK);
  const owner = target.id ? registeredTruckOwner(target) || truckOwnerName(target) : (target.ownerName || "");
  const saved = await prisma.tripTruckChange.create({
    data: {
      tripId: trip.id,
      currentTruckId: current.truckId,
      currentPlate: current.plate,
      currentOwner: current.owner,
      currentDriverId: current.driverId,
      currentDriverName: current.driverName,
      proposedTruckId: target.id || null,
      proposedPlate: target.registration,
      proposedOwner: owner,
      proposedCompany: (target.truckCompany || owner).trim(),
      proposedPhone: text(input, "ownerPhone") || text(input, "proposedPhone"),
      proposedDriverId: text(input, "driverId") || target.driverId || null,
      registerNew: !target.id,
      reason,
      updateFuel: yes(input.updateFuel),
      requestedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "TripTruckChange",
    entityId: saved.id,
    blId: trip.blId,
    module: "TRANSPORT",
    summary: `Truck change requested on unpaid trip ${trip.container?.number || trip.bl.blNumber}: ${current.plate || "—"} (${current.owner || "no owner"}) to ${saved.proposedPlate} (${saved.proposedOwner || "no owner"}). Reason: ${reason}`,
    before: snapshotTruck(current),
    after: { requestId: saved.id, proposedPlate: saved.proposedPlate, proposedOwner: saved.proposedOwner, reason },
  });
  return saved;
}

export async function countPendingTripTruckChanges(): Promise<number> {
  return prisma.tripTruckChange.count({ where: { status: "PENDING" } });
}

export async function pendingTripTruckChangeIds(tripIds: string[]): Promise<Set<string>> {
  if (!tripIds.length) return new Set();
  const rows = await prisma.tripTruckChange.findMany({
    where: { tripId: { in: tripIds }, status: "PENDING" },
    select: { tripId: true },
  });
  return new Set(rows.map((row) => row.tripId));
}

export async function listPendingTripTruckChanges() {
  const rows = await prisma.tripTruckChange.findMany({
    where: { status: "PENDING" },
    include: {
      requestedBy: { select: { name: true } },
      trip: { include: { container: { select: { number: true } }, bl: { select: { blNumber: true, id: true } }, truck: true, driver: true, payments: { select: { id: true } } } },
    },
    orderBy: { requestedAt: "asc" },
  });
  const detailed = [];
  for (const row of rows) {
    const fieldLoading = await fieldLoadingForTrip(row.trip);
    const fuel = await fuelLinkForTrip(row.trip as LoadedTrip);
    detailed.push({
      id: row.id,
      tripId: row.tripId,
      container: row.trip.container?.number || (row.trip.cargoType === "LOOSE" ? "Loose Cargo" : "—"),
      blNumber: row.trip.bl.blNumber,
      currentPlate: row.currentPlate,
      currentOwner: row.currentOwner,
      proposedPlate: row.proposedPlate,
      proposedOwner: row.proposedOwner,
      registerNew: row.registerNew,
      fieldLoading,
      fieldMismatch: fieldLoadingMismatch(row.currentPlate, fieldLoading),
      fuel,
      requester: row.requestedBy.name,
      requestedAt: row.requestedAt,
      reason: row.reason,
      paid: tripHasPayment(row.trip.payments),
      needsMileage: !storedDriverMileage(row.trip).yes && truckMileageLocked(
        row.proposedTruckId
          ? (await prisma.truck.findUnique({ where: { id: row.proposedTruckId } })) || { ownerName: row.proposedOwner, truckCompany: row.proposedCompany, transporterName: row.proposedOwner }
          : { ownerName: row.proposedOwner, truckCompany: row.proposedCompany, transporterName: row.proposedOwner, ownerOther: row.proposedCompany },
        await driverMileageLockKeys(),
      ),
    });
  }
  return detailed;
}

export async function decideTripTruckChange(actor: Principal, input: Record<string, string>) {
  if (!canDecideTripTruckChange(actor)) throw new OfficeError("Only Admin, Super Admin or Owner can approve or reject a truck change", 403);
  const decision = text(input, "decision").toUpperCase();
  if (decision !== "APPROVE" && decision !== "REJECT") throw new OfficeError("Choose Approve or Reject");
  const request = await prisma.tripTruckChange.findUnique({ where: { id: text(input, "requestId") } });
  if (!request || request.status !== "PENDING") throw new OfficeError("That truck change is no longer waiting", 404);
  const trip = await loadTrip(request.tripId);
  if (!trip) throw new OfficeError("Trip not found", 404);
  if (decision === "REJECT") {
    const note = text(input, "decisionNote") || text(input, "reason");
    await prisma.tripTruckChange.update({
      where: { id: request.id },
      data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note },
    });
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "TripTruckChange",
      entityId: request.id,
      blId: trip.blId,
      module: "TRANSPORT",
      summary: `Rejected truck change on ${trip.container?.number || trip.bl.blNumber}: ${request.currentPlate || "—"} to ${request.proposedPlate}. ${note ? `Note: ${note}` : "No rejection note."}`,
      before: { status: "PENDING", currentPlate: request.currentPlate, proposedPlate: request.proposedPlate },
      after: { status: "REJECTED", decisionNote: note },
    });
    return { status: "REJECTED" as const };
  }
  if (tripHasPayment(trip.payments)) throw new OfficeError(PAID_TRIP_TRUCK_BLOCK);
  await applyTripTruckChange(actor, trip, {
    ...input,
    tripId: trip.id,
    truckId: request.proposedTruckId || "",
    plate: request.proposedPlate,
    ownerName: request.proposedOwner,
    truckCompany: request.proposedCompany,
    ownerPhone: request.proposedPhone,
    reason: request.reason,
    driverMode: text(input, "driverMode") || (request.proposedDriverId ? "pick" : "new-truck"),
    driverId: text(input, "driverId") || request.proposedDriverId || "",
    updateFuel: text(input, "updateFuel") || (request.updateFuel ? "yes" : ""),
  }, { source: "approval", requestId: request.id });
  return { status: "APPROVED" as const };
}
