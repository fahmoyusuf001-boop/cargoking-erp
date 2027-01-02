import { Prisma } from "@prisma/client";
import { rateCardAmount, specialCargoLabel, transportTypeFromStored } from "@/lib/transport-rates";
import { listTransportRateCards } from "@/server/transport-rates";

function rateNoteFor(container: { transportType?: string | null; containerType?: string | null; dg?: boolean | null }, destination: string, rates: Awaited<ReturnType<typeof listTransportRateCards>>) {
  const type = transportTypeFromStored(container);
  const amount = rateCardAmount(rates, type, destination);
  const permit = rates.find((row) => row.containerType === type && row.destinationKey === destination.trim().toLowerCase())?.permitKes || 0;
  if (amount == null) return type === "NORMAL" ? null : `No rate card for ${type} to ${destination}`;
  return `Rate card KSH ${amount.toLocaleString("en-KE")}${permit ? ` including permit KSH ${permit.toLocaleString("en-KE")}` : ""}`;
}
import { writeAudit } from "@/lib/audit";
import { isoDate, nairobiToday } from "@/lib/dates";
import { guaranteeShareFileName } from "@/lib/guarantee-share";
import { clientLabel, containerReturned, containerSummary, eirSlot, GUARANTEE_SLOT } from "@/lib/office";
import { isSuperAdmin } from "@/lib/account-guards";
import { TRANSPORT_PAY, canEditTripRates, canPayTransport, isAdmin, type Principal } from "@/lib/permissions";
import { requestRecordDeletion } from "@/server/record-delete";
import { prisma } from "@/lib/prisma";
import { sendSms, smsText } from "@/lib/sms";
import {
  CONTAINER_DUPLICATE,
  CONTAINER_MISSING,
  DEFAULT_DROP_DAYS,
  TRUCK_MISSING,
  TRUCK_OPEN,
  cityKey,
  containerShapeOk,
  destinationSuggestions,
  displayCity,
  detentionBanner,
  detentionBill,
  fuelCharge,
  fullPaymentIssue,
  guaranteeTone,
  isNairobiDestination,
  loadingProgress,
  moneyRound,
  netOwed,
  eirPaymentIssue,
  emptyReturnLabel,
  tripAmountIssue,
  normaliseContainer,
  fleetOwnerFromCompany,
  ownTruck,
  ownerKey,
  ownerLabel,
  canonicalOwnerCompanyName,
  storeOwnerName,
  paymentDueDate,
  paymentProofIssues,
  rateOverridden,
  truckOwnerName,
  returnProgress,
  smsDue,
  transportGapMessage,
} from "@/lib/transport";
import { mileageDeduction, parseEditedDriverMileage, parseRecordedDriverMileage, storedDriverMileage } from "@/lib/driver-mileage";
import { truckHasMileageLock } from "@/server/driver-mileage-store";
import {
  duplicateTruckMessage,
  findTruckByPlate,
  normalizeTruckPlate,
  registeredTruckOwner,
  truckOwnerFieldsIssue,
} from "@/lib/truck-registry";
import { registeredTruckIdentity, sameOwnerName } from "@/lib/truck-owner-lock";
import { rememberFuelCompany } from "@/server/fuel-store";
import { guardSimilarOwnerNames } from "@/server/similar-owner-name";
import { OfficeError } from "@/server/office-store";
import { pumpFuelAccounted, pumpFuelPaymentMessage } from "@/lib/fuel-records";
import { pumpFuelForContainer, pumpFuelForLoose } from "@/server/fuel-store";
import { fuelCargoType, looseBlKey } from "@/lib/fuel-records";
import { saveUpload } from "@/server/stored-files";
import { getSettings } from "@/server/queries";
import { ACTIVE_TRIP } from "@/lib/active-trip";

function day(value: string | null | undefined): Date | null {
  const text = (value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return new Date(`${text}T12:00:00.000Z`);
}

function text(input: Record<string, string>, key: string): string {
  return String(input[key] ?? "").trim();
}

function num(value: { toString(): string } | number | null | undefined): number {
  if (value == null || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function assertTransport(user: Principal) {
  if (!user.permissions.TRANSPORT.view) throw new OfficeError("You do not have access to this module", 403);
}

function assertEmpty(user: Principal) {
  if (!user.permissions.EMPTY.view) throw new OfficeError("You do not have access to this module", 403);
}

export async function tripStatementLines(blIds: string[]) {
  const grouped = new Map<string, { label: string; amount: number; currency: "KSH"; ksh: number; invoiceRef?: string; sideBySide?: string }[]>();
  if (!blIds.length) return grouped;
  const trips = await prisma.trip.findMany({
    where: { blId: { in: blIds }, extraTransport: { gt: 0 }, ...ACTIVE_TRIP },
    include: { container: true },
  });
  for (const trip of trips) {
    const amount = num(trip.extraTransport);
    const line = {
      label: `Extra transport to ${trip.destinationName} · ${trip.container?.number || "trip"}`,
      amount,
      currency: "KSH" as const,
      ksh: amount,
      invoiceRef: undefined as string | undefined,
      sideBySide: undefined as string | undefined,
    };
    grouped.set(trip.blId, [...(grouped.get(trip.blId) ?? []), line]);
  }
  return grouped;
}

export async function listTrucks(type?: string) {
  const trucks = await prisma.truck.findMany({
    where: type && type !== "ALL" ? { truckType: { equals: type, mode: "insensitive" } } : {},
    include: { driver: true, trips: { where: { open: true, ...ACTIVE_TRIP }, select: { id: true } } },
    orderBy: { registration: "asc" },
  });
  return trucks;
}

async function existingTruckForPlate(plate: string, excludeId?: string | null) {
  const trucks = await prisma.truck.findMany({
    select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true },
  });
  return findTruckByPlate(trucks, plate, excludeId);
}

export async function registerTruck(actor: Principal, input: Record<string, string>) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const plate = normalizeTruckPlate(text(input, "truckNumber") || text(input, "plate"));
  if (!plate) throw new OfficeError("Truck Number is required");
  const ownerName = canonicalOwnerCompanyName(text(input, "ownerName"));
  if (!ownerName) throw new OfficeError("Truck Owner is required");
  const truckCompany = canonicalOwnerCompanyName(text(input, "truckCompany") || ownerName);
  if (!truckCompany) throw new OfficeError("Truck Company is required");
  const phone = text(input, "ownerPhone");
  if (!phone) throw new OfficeError("Owner phone is required");
  const mapped = fleetOwnerFromCompany(truckCompany);
  const company = mapped.ownerCompany;
  const ownerOther = mapped.ownerOther;
  const namesIssue = truckOwnerFieldsIssue({ ownerName, ownerCompany: company, ownerOther, truckCompany, transporterName: ownerLabel(company, ownerOther, ownerName) });
  if (namesIssue) throw new OfficeError(namesIssue);
  await guardSimilarOwnerNames(actor, [ownerName, truckCompany], text(input, "confirmSimilar") === "1");
  const existing = await existingTruckForPlate(plate);
  if (existing) throw new OfficeError(duplicateTruckMessage(existing.registration, registeredTruckOwner(existing)));
  await rememberFuelCompany(truckCompany);
  const type = text(input, "truckType") === "Skeleton" ? "Skeleton" : "Flatbed";
  const driver = text(input, "driverName")
    ? await prisma.driver.create({
        data: {
          name: text(input, "driverName"),
          phone: text(input, "driverPhone") || null,
          idNumber: text(input, "driverIdNo") || null,
          licenceNo: text(input, "driverLicence") || null,
        },
      })
    : null;
  const truck = await prisma.truck.create({
    data: {
      registration: plate,
      truckType: type,
      ownFleet: company === "CARGOKING",
      trailerPlate: text(input, "trailerPlate") ? normalizeTruckPlate(text(input, "trailerPlate")) : null,
      makeModel: text(input, "makeModel") || null,
      year: text(input, "year") && Number.isFinite(Number(input.year)) ? Number(input.year) : null,
      chassisNumber: text(input, "chassisNumber") || null,
      ownerCompany: company,
      ownerOther,
      ownerName,
      truckCompany,
      ownerIdNo: text(input, "ownerIdNo") || null,
      kraPin: text(input, "kraPin") || null,
      ownerPhone: phone,
      transporterName: ownerLabel(company, ownerOther, ownerName),
      driverId: driver?.id,
      status: "AVAILABLE",
    },
  });
  await writeAudit({ userId: actor.id, action: "CREATE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `Registered truck ${plate}` });
  const { clearRegisteredTruckAlerts } = await import("@/server/field-check");
  await clearRegisteredTruckAlerts();
  return truck;
}

export async function updateTruckRegistry(actor: Principal, input: Record<string, string>) {
  assertTransport(actor);
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only Admin can edit or deactivate a truck.", 403);
  const id = text(input, "id");
  const truck = id ? await prisma.truck.findUnique({ where: { id } }) : null;
  if (!truck) throw new OfficeError("Truck not found", 404);
  if (text(input, "action") === "deactivate" || text(input, "action") === "activate") {
    const status = text(input, "action") === "deactivate" ? "INACTIVE" : "AVAILABLE";
    const saved = await prisma.truck.update({ where: { id: truck.id }, data: { status } });
    await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `${status === "INACTIVE" ? "Deactivated" : "Activated"} truck ${truck.registration}` });
    return saved;
  }
  const ownerName = canonicalOwnerCompanyName(text(input, "ownerName") || text(input, "truckCompany"));
  const truckCompany = canonicalOwnerCompanyName(text(input, "truckCompany") || ownerName);
  if (!ownerName && !truckCompany) throw new OfficeError("Truck Owner and Truck Company are required");
  const mapped = fleetOwnerFromCompany(truckCompany);
  const namesIssue = truckOwnerFieldsIssue({
    ownerName,
    ownerCompany: mapped.ownerCompany,
    ownerOther: mapped.ownerOther,
    truckCompany,
    transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName),
  });
  if (namesIssue) throw new OfficeError(namesIssue);
  const currentNames = [truck.ownerName || "", truck.truckCompany || "", truck.transporterName || "", truck.ownerOther || ""];
  const changedNames = [ownerName, truckCompany].filter((name) => !currentNames.some((current) => ownerKey(current) === ownerKey(name)));
  await guardSimilarOwnerNames(actor, changedNames, text(input, "confirmSimilar") === "1", currentNames);
  const nextPlate = text(input, "truckNumber") || text(input, "registration") || text(input, "plate");
  const plate = nextPlate ? normalizeTruckPlate(nextPlate) : truck.registration;
  if (nextPlate && !plate) throw new OfficeError("Truck Number is required");
  if (plate !== truck.registration) {
    const clash = await existingTruckForPlate(plate, truck.id);
    if (clash) throw new OfficeError(duplicateTruckMessage(clash.registration, registeredTruckOwner(clash)));
  } else {
    const clash = await existingTruckForPlate(truck.registration, truck.id);
    if (clash) throw new OfficeError(duplicateTruckMessage(clash.registration, registeredTruckOwner(clash)));
  }
  await rememberFuelCompany(truckCompany);
  const previous = registeredTruckIdentity(truck);
  const nextIdentity = registeredTruckIdentity({ ownerName, truckCompany, transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName), ownerOther: mapped.ownerOther, ownerCompany: mapped.ownerCompany });
  const ownerChanged = !sameOwnerName(previous.owner, nextIdentity.owner) || !sameOwnerName(previous.company, nextIdentity.company);
  const syncHistory = text(input, "syncHistory") === "yes";
  const saved = await prisma.$transaction(async (tx) => {
    const updated = await tx.truck.update({
      where: { id: truck.id },
      data: {
        registration: plate,
        ownerName,
        truckCompany,
        ownerCompany: mapped.ownerCompany,
        ownerOther: mapped.ownerOther,
        ownFleet: mapped.ownerCompany === "CARGOKING",
        transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName),
      },
    });
    if (ownerChanged && syncHistory) await syncLinkedTruckRecords(tx, truck, updated);
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "Truck",
      entityId: truck.id,
      module: "TRANSPORT",
      summary: `Updated truck ${updated.registration}${ownerChanged && syncHistory ? " and past records that still showed the previous owner or company" : ""}`,
      before: { ownerName: truck.ownerName, truckCompany: truck.truckCompany, transporterName: truck.transporterName },
      after: { ownerName: updated.ownerName, truckCompany: updated.truckCompany, transporterName: updated.transporterName, syncHistory: ownerChanged && syncHistory },
    }, tx);
    return updated;
  });
  return saved;
}

async function syncLinkedTruckRecords(
  tx: { fuelRecord: typeof prisma.fuelRecord; fieldLoadingTruck: typeof prisma.fieldLoadingTruck },
  before: { id: string; ownerName?: string | null; truckCompany?: string | null; transporterName?: string | null; ownerOther?: string | null; ownerCompany?: string | null },
  after: { id: string; ownerName?: string | null; truckCompany?: string | null; transporterName?: string | null; ownerOther?: string | null; ownerCompany?: string | null },
) {
  const next = registeredTruckIdentity(after);
  const fuel = await tx.fuelRecord.findMany({ where: { truckId: before.id }, select: { id: true, truckOwner: true, truckCompany: true } });
  for (const row of fuel) {
    if (row.truckOwner === next.owner && row.truckCompany === next.company) continue;
    await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner: next.owner, truckCompany: next.company } });
  }
  const loads = await tx.fieldLoadingTruck.findMany({ where: { truckId: before.id }, select: { id: true, ownerName: true } });
  for (const row of loads) {
    if (row.ownerName === next.owner) continue;
    await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: next.owner } });
  }
}

async function containerCatalog() {
  const rows = await prisma.container.findMany({
    include: {
      ownFleetReservation: { include: { reservedBy: { select: { name: true } } } },
      bl: { include: { consignee: true, containers: true, trips: { where: ACTIVE_TRIP, select: { containerId: true } } } },
    },
  });
  return rows.map((container) => {
    const loaded = new Set(container.bl.trips.map((trip) => trip.containerId).filter(Boolean));
    return {
      id: container.id,
      number: normaliseContainer(container.number),
      raw: container.number,
      size: container.size,
      blId: container.blId,
      blNumber: container.bl.blNumber,
      containerBadge: containerSummary(container.bl.containers),
      consignee: container.bl.consignee.name,
      client: clientLabel(container.bl.officeClient, container.bl.officeClientOther),
      total: container.bl.containers.length,
      loaded: container.bl.containers.filter((item) => loaded.has(item.id)).length,
      reservedByName: container.ownFleetReservation?.reservedBy.name || "",
      specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg }),
      destination: container.bl.finalDestinationTown || "",
    };
  });
}

export async function listUnrecordedTrips() {
  const { unrecordedBl, blDischargeDate, dischargedAfterCutoff } = await import("@/lib/unrecorded-trips");
  const { clientLabel } = await import("@/lib/office");
  const { isoDate } = await import("@/lib/dates");
  const bls = await prisma.billOfLading.findMany({
    where: {
      OR: [
        { doRecord: { is: { paid: true } } },
        { payments: { some: { kind: "DO", status: "APPROVED" } } },
      ],
    },
    include: {
      consignee: true,
      accounting: { select: { containerCount: true } },
      containers: { orderBy: { number: "asc" } },
      trips: { where: ACTIVE_TRIP, include: { truck: true, container: true } },
    },
    orderBy: { blNumber: "asc" },
  });
  return bls.flatMap((bl) => {
    const dischargeDate = blDischargeDate({
      blDischargeDate: isoDate(bl.dischargeDate),
      containerDischargeDates: bl.containers.map((container) => isoDate(container.dischargeDate)),
    });
    if (!dischargedAfterCutoff(dischargeDate) || !dischargeDate) return [];
    const row = unrecordedBl({
      id: bl.id,
      blNumber: bl.blNumber,
      client: clientLabel(bl.officeClient, bl.officeClientOther),
      consignee: bl.consignee.name,
      dischargeDate,
      expectedCount: bl.accounting?.containerCount ?? null,
      containers: bl.containers.map((container) => ({ id: container.id, number: container.number, size: container.size, specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg }) })),
      trips: bl.trips.map((trip) => ({
        containerId: trip.containerId,
        containerNumber: trip.container?.number || "",
        truck: trip.truck?.registration || "",
        loadingDate: isoDate(trip.loadingDate),
      })),
    });
    return row ? [row] : [];
  });
}

export async function unrecordedTripCount() {
  return (await listUnrecordedTrips()).length;
}

export async function tripFormData() {
  const { listDriverMileageLocks } = await import("@/server/driver-mileage-store");
  const [trucks, catalog, mileageLocks] = await Promise.all([
    prisma.truck.findMany({ include: { driver: true, trips: { where: { open: true, ...ACTIVE_TRIP }, select: { id: true } } }, orderBy: { registration: "asc" } }),
    containerCatalog(),
    listDriverMileageLocks(),
  ]);
  return {
    trucks: trucks.map((truck) => ({
      id: truck.id,
      plate: truck.registration,
      type: truck.truckType,
      open: truck.trips.length > 0,
      owner: ownerLabel(truck.ownerCompany, truck.ownerOther, truck.transporterName),
      company: truck.ownerCompany || (truck.ownFleet ? "CARGOKING" : "OTHER"),
      ownerName: truck.ownerName || "",
      ownerOther: truck.ownerOther || "",
      truckCompany: truck.truckCompany || "",
      transporterName: truck.transporterName || "",
      ownerCompany: truck.ownerCompany || "",
      driverName: truck.driver?.name || "",
      driverPhone: truck.driver?.phone || "",
      driverIdNo: truck.driver?.idNumber || "",
      driverLicence: truck.driver?.licenceNo || "",
    })),
    rates: (await prisma.tripRate.findMany({ where: { active: true }, orderBy: { name: "asc" } })).map((rate) => ({
      name: rate.name,
      amount: rate.amount == null ? null : num(rate.amount),
    })),
    mileageLocks,
    containers: catalog,
    looseBls: (await prisma.billOfLading.findMany({
      where: { cargoType: "LOOSE" },
      include: { consignee: true },
      orderBy: { blNumber: "asc" },
      take: 400,
    })).map((row) => ({ blNumber: row.blNumber, consignee: row.consignee.name })),
  };
}

export async function recordTrip(actor: Principal, input: Record<string, string>) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const loading = (input.loadingDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(loading)) throw new OfficeError("Loading date is required");
  if (fuelCargoType(input.cargoType) === "LOOSE") return recordLooseTrip(actor, input, loading);
  const number = normaliseContainer(input.container || "");
  if (!containerShapeOk(number)) throw new OfficeError(CONTAINER_MISSING);
  const matches = (await containerCatalog()).filter((row) => row.number === number);
  if (!matches.length) throw new OfficeError(CONTAINER_MISSING);
  const taken = await prisma.trip.findMany({ where: { containerId: { in: matches.map((row) => row.id) }, ...ACTIVE_TRIP }, select: { containerId: true } });
  const takenIds = new Set(taken.map((row) => row.containerId));
  const container = matches.find((row) => !takenIds.has(row.id));
  if (!container) throw new OfficeError(CONTAINER_DUPLICATE);
  const plate = (input.truck || "").replace(/\s+/g, "").toUpperCase();
  const truck = await prisma.truck.findFirst({ where: { registration: { equals: plate, mode: "insensitive" } }, include: { trips: { where: { open: true, ...ACTIVE_TRIP }, select: { id: true } } } });
  if (!truck) throw new OfficeError(TRUCK_MISSING);
  if (truck.trips.length) throw new OfficeError(TRUCK_OPEN);
  const { assertReservedContainerTruck } = await import("@/server/own-fleet-reserve-truck");
  await assertReservedContainerTruck({ containerId: container.id, truckId: truck.id });
  const destination = displayCity(text(input, "destination"));
  if (!destination) throw new OfficeError("Destination is required");
  const base = num(input.baseRate);
  if (!(base > 0)) throw new OfficeError("Base rate is required");
  const listed = await prisma.tripRate.findFirst({ where: { nameKey: cityKey(destination), active: true } });
  const listedAmount = listed?.amount == null ? null : num(listed.amount);
  const overridden = rateOverridden(listedAmount, base);
  const nairobi = isNairobiDestination(destination);
  const extra = 0;
  const pump = await pumpFuelForContainer(number);
  const fuelPaid = input.fuelPaid === "yes";
  const litres = fuelPaid ? num(input.fuelLitres) : 0;
  const price = fuelPaid ? num(input.fuelPrice) : 0;
  const receipt = fuelPaid ? (text(input, "fuelReceipt") || (pump ? "PUMP" : "")) : "";
  if (pump && !fuelPaid) throw new OfficeError("This container was fueled at the pump. Set Fuel paid on behalf to Yes and record the pump litres and price before saving the trip.");
  if (fuelPaid && (!(litres > 0) || !(price > 0) || !receipt)) throw new OfficeError("Litres, price per litre and the receipt number are required when fuel is paid");
  if (pump && !pumpFuelAccounted({ fuelPaid, fuelLitres: litres, fuelPrice: price, fuelTotal: fuelCharge(litres, price) }, pump)) {
    throw new OfficeError(`This container was fueled at the pump (${pump.litres} L · KES ${pump.totalCost.toLocaleString("en-KE")}). Record those litres and the pump price before saving the trip.`);
  }
  const fuel = fuelCharge(litres, price);
  const mileage = parseRecordedDriverMileage(input, { locked: await truckHasMileageLock(truck) });
  if ("error" in mileage) throw new OfficeError(mileage.error);
  const payable = 0;
  const driver = text(input, "driverName")
    ? await prisma.driver.create({
        data: {
          name: text(input, "driverName"),
          phone: text(input, "driverPhone") || null,
          idNumber: text(input, "driverIdNo") || null,
          licenceNo: text(input, "driverLicence") || null,
        },
      })
    : null;
  const trip = await prisma.trip.create({
    data: {
      blId: container.blId,
      containerId: container.id,
      truckId: truck.id,
      driverId: driver?.id || truck.driverId,
      destinationName: destination,
      cargoType: "CONTAINERIZED",
      outsideNairobi: !nairobi,
      status: "IN_TRANSIT",
      loadingDate: day(loading),
      baseRate: base,
      baseRateOverridden: overridden,
      extraTransport: extra,
      transporterExtra: payable,
      fuelPaid,
      fuelLitres: fuelPaid ? litres : null,
      fuelPrice: fuelPaid ? price : null,
      fuelReceipt: receipt || null,
      fuelTotal: fuel,
      driverMileage: mileage.yes,
      driverMileageAmount: mileage.amount,
      paymentDue: day(paymentDueDate(loading)),
      extraConfirmed: true,
      netOwed: netOwed({ base, extra, fuel, mileage: mileage.amount }),
      open: true,
      recordedAt: new Date(),
    },
  });
  if (driver) await prisma.truck.update({ where: { id: truck.id }, data: { driverId: driver.id } });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "Trip",
    entityId: trip.id,
    blId: container.blId,
    module: "TRANSPORT",
    summary: `Trip recorded for ${container.raw} on ${plate}`,
  });
  await syncTransportAlerts();
  const { warningForTrip } = await import("@/server/field-check");
  const warning = await warningForTrip({ blId: container.blId, container: container.raw || number, plate, loadingDate: loading });
  return { trip, warning };
}

async function recordLooseTrip(actor: Principal, input: Record<string, string>, loading: string) {
  const blNumber = (input.blNumber || "").trim();
  if (!blNumber) throw new OfficeError("BL Number is required");
  const looseBls = await prisma.billOfLading.findMany({ where: { cargoType: "LOOSE" }, select: { id: true, blNumber: true } });
  const bl = looseBls.find((row) => looseBlKey(row.blNumber) === looseBlKey(blNumber));
  if (!bl) throw new OfficeError("Record this Loose Cargo BL in Updates before recording the trip.");
  const plate = (input.truck || "").replace(/\s+/g, "").toUpperCase();
  const truck = await prisma.truck.findFirst({ where: { registration: { equals: plate, mode: "insensitive" } }, include: { trips: { where: { open: true, ...ACTIVE_TRIP }, select: { id: true } } } });
  if (!truck) throw new OfficeError(TRUCK_MISSING);
  if (truck.trips.length) throw new OfficeError(TRUCK_OPEN);
  const destination = displayCity(text(input, "destination"));
  if (!destination) throw new OfficeError("Destination is required");
  const base = num(input.baseRate);
  if (!(base > 0)) throw new OfficeError("Base rate is required");
  const listed = await prisma.tripRate.findFirst({ where: { nameKey: cityKey(destination), active: true } });
  const listedAmount = listed?.amount == null ? null : num(listed.amount);
  const overridden = rateOverridden(listedAmount, base);
  const nairobi = isNairobiDestination(destination);
  const pump = await pumpFuelForLoose(truck.registration, bl.blNumber);
  const fuelPaid = input.fuelPaid === "yes";
  const litres = fuelPaid ? num(input.fuelLitres) : 0;
  const price = fuelPaid ? num(input.fuelPrice) : 0;
  const receipt = fuelPaid ? (text(input, "fuelReceipt") || (pump ? "PUMP" : "")) : "";
  if (pump && !fuelPaid) throw new OfficeError("This truck was fueled at the pump for this Loose Cargo BL. Set Fuel paid on behalf to Yes and record the pump litres and price before saving the trip.");
  if (fuelPaid && (!(litres > 0) || !(price > 0) || !receipt)) throw new OfficeError("Litres, price per litre and the receipt number are required when fuel is paid");
  if (pump && !pumpFuelAccounted({ fuelPaid, fuelLitres: litres, fuelPrice: price, fuelTotal: fuelCharge(litres, price) }, pump)) {
    throw new OfficeError(`This truck was fueled at the pump for this Loose Cargo BL (${pump.litres} L · KES ${pump.totalCost.toLocaleString("en-KE")}). Record those litres and the pump price before saving the trip.`);
  }
  const fuel = fuelCharge(litres, price);
  const mileage = parseRecordedDriverMileage(input, { locked: await truckHasMileageLock(truck) });
  if ("error" in mileage) throw new OfficeError(mileage.error);
  const driver = text(input, "driverName")
    ? await prisma.driver.create({
        data: {
          name: text(input, "driverName"),
          phone: text(input, "driverPhone") || null,
          idNumber: text(input, "driverIdNo") || null,
          licenceNo: text(input, "driverLicence") || null,
        },
      })
    : null;
  const trip = await prisma.trip.create({
    data: {
      blId: bl.id,
      truckId: truck.id,
      driverId: driver?.id || truck.driverId,
      destinationName: destination,
      cargoType: "LOOSE",
      loadNote: (input.loadNote || "").trim().slice(0, 80),
      outsideNairobi: !nairobi,
      status: "IN_TRANSIT",
      loadingDate: day(loading),
      baseRate: base,
      baseRateOverridden: overridden,
      extraTransport: 0,
      transporterExtra: 0,
      fuelPaid,
      fuelLitres: fuelPaid ? litres : null,
      fuelPrice: fuelPaid ? price : null,
      fuelReceipt: receipt || null,
      fuelTotal: fuel,
      driverMileage: mileage.yes,
      driverMileageAmount: mileage.amount,
      paymentDue: day(paymentDueDate(loading)),
      extraConfirmed: true,
      netOwed: netOwed({ base, extra: 0, fuel, mileage: mileage.amount }),
      open: true,
      recordedAt: new Date(),
    },
  });
  if (driver) await prisma.truck.update({ where: { id: truck.id }, data: { driverId: driver.id } });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "Trip",
    entityId: trip.id,
    blId: bl.id,
    module: "TRANSPORT",
    summary: `Loose Cargo trip recorded for ${bl.blNumber} on ${plate}`,
  });
  await syncTransportAlerts();
  return { trip, warning: "" };
}

export async function listTripRates() {
  const rows = await prisma.tripRate.findMany({
    include: { changes: { include: { by: { select: { name: true } } }, orderBy: { effectiveFrom: "desc" }, take: 8 } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    active: row.active,
    amount: row.amount == null ? null : num(row.amount),
    changes: row.changes.map((change) => ({
      amount: change.amount == null ? null : num(change.amount),
      active: change.active,
      at: change.effectiveFrom.toISOString(),
      by: change.by?.name || (change.note === "Seeded" ? "Seeded" : "—"),
    })),
  }));
}

export async function saveTripRate(actor: Principal, input: { id?: string; name?: string; amount?: string; active?: string }) {
  if (!canEditTripRates(actor)) throw new OfficeError("You cannot change trip rates", 403);
  const existing = input.id ? await prisma.tripRate.findUnique({ where: { id: input.id } }) : null;
  if (input.id && !existing) throw new OfficeError("That destination was not found", 404);
  const turningOff = input.active === "no";
  const name = displayCity(input.name || existing?.name || "");
  const key = cityKey(name);
  if (!key) throw new OfficeError("City name is required");
  const rawAmount = (input.amount || "").trim();
  const amount = rawAmount === "" ? existing?.amount == null ? null : num(existing.amount) : num(rawAmount);
  if (!turningOff && (amount == null || !(amount > 0))) throw new OfficeError("Rate must be greater than 0");
  const clash = await prisma.tripRate.findUnique({ where: { nameKey: key } });
  if (clash && clash.id !== existing?.id) throw new OfficeError("That city is already on the list");
  const active = turningOff ? false : true;
  const saved = existing
    ? await prisma.tripRate.update({ where: { id: existing.id }, data: { name, nameKey: key, amount: turningOff ? existing.amount : amount, active } })
    : await prisma.tripRate.create({ data: { name, nameKey: key, amount, active: true } });
  await prisma.tripRateChange.create({
    data: { rateId: saved.id, amount: saved.amount, active: saved.active, byId: actor.id, note: existing ? (turningOff ? "Deactivated" : "Updated") : "Added" },
  });
  await writeAudit({
    userId: actor.id,
    action: existing ? "UPDATE" : "CREATE",
    entity: "TripRate",
    entityId: saved.id,
    module: "TRANSPORT",
    summary: `${existing ? (turningOff ? "Deactivated" : "Updated") : "Added"} destination ${saved.name}${saved.amount == null ? "" : ` at KSh ${num(saved.amount).toLocaleString("en-KE")}`}`,
  });
  return saved;
}

export async function monthlyTrips(month: string, filters: { client?: string; truck?: string; owner?: string; destination?: string; bl?: string; status?: string }) {
  const key = /^\d{4}-\d{2}$/.test(month) ? month : nairobiToday().slice(0, 7);
  const [year, mon] = key.split("-").map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const from = new Date(`${key}-01T00:00:00.000Z`);
  const to = new Date(`${key}-${String(last).padStart(2, "0")}T23:59:59.999Z`);
  const trips = await prisma.trip.findMany({
    where: { loadingDate: { gte: from, lte: to }, ...ACTIVE_TRIP },
    include: { bl: { include: { consignee: true, containers: { select: { size: true, containerType: true } } } }, container: true, truck: { include: { driver: true } }, driver: true, payments: { include: { paidBy: { select: { name: true } }, batch: true } } },
    orderBy: { loadingDate: "asc" },
  });
  const eirSlots = trips.map((trip) => trip.containerId).filter((id): id is string => Boolean(id)).map((id) => eirSlot(id));
  const eirFiles = eirSlots.length
    ? await prisma.attachment.findMany({ where: { slotKey: { in: eirSlots }, superseded: false, missingNote: null }, select: { slotKey: true } })
    : [];
  const eirReady = new Set(eirFiles.map((file) => file.slotKey));
  const { driverMileageLockKeys } = await import("@/server/driver-mileage-store");
  const { truckMileageLocked } = await import("@/lib/driver-mileage");
  const mileageLocks = await driverMileageLockKeys();
  const rateCards = await listTransportRateCards();
  const rows = trips.map((trip) => {
    const base = num(trip.baseRate);
    const extra = num(trip.extraTransport);
    const fuel = num(trip.fuelTotal);
    const mileage = mileageDeduction(trip);
    const paidAmount = moneyRound(trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0));
    const latest = [...trip.payments].sort((a, b) => b.paidOn.getTime() - a.paidOn.getTime())[0];
    const batch = latest?.batch;
    const mode = batch?.mode || "";
    const reference = mode === "CHEQUE" ? batch?.chequeNumber || "" : mode === "ONLINE" ? batch?.reference || "" : mode === "CASH" ? "" : latest?.method || "";
    const net = netOwed({ base, extra, fuel, mileage, paid: paidAmount });
    const plate = trip.truck?.registration || "";
    const trailer = trip.truck?.trailerPlate || "";
    const owner = truckOwnerName(trip.truck || { transporterName: trip.outsideTransporter });
    return {
      id: trip.id,
      date: isoDate(trip.loadingDate),
      due: isoDate(trip.paymentDue),
      container: trip.cargoType === "LOOSE" ? `Loose Cargo${trip.loadNote ? ` · ${trip.loadNote}` : ""}` : (trip.container?.number || "—"),
      specialTag: trip.container ? specialCargoLabel({ transportType: trip.container.transportType, containerType: trip.container.containerType, dg: trip.container.dg }) : null,
      rateNote: trip.container ? rateNoteFor(trip.container, trip.destinationName, rateCards) : null,
      cargoType: trip.cargoType === "LOOSE" ? "LOOSE" : "CONTAINERIZED",
      loadNote: trip.loadNote || "",
      blNumber: trip.bl.blNumber,
      containerBadge: containerSummary(trip.bl.containers || []),
      blId: trip.blId,
      client: clientLabel(trip.bl.officeClient, trip.bl.officeClientOther),
      consignee: trip.bl.consignee.name,
      destination: trip.destinationName,
      truck: plate || "—",
      trailer,
      truckLabel: plate ? (trailer ? `${plate} · ${trailer}` : plate) : "—",
      owner,
      ownerKey: ownerKey(owner) || trip.truck?.ownerCompany || (trip.truck?.ownFleet ? "cargoking" : "other"),
      base,
      overridden: trip.baseRateOverridden,
      extra,
      payable: num(trip.transporterExtra),
      fuel,
      driverMileage: storedDriverMileage(trip).yes,
      driverMileageAmount: mileage,
      mileageLocked: truckMileageLocked(trip.truck, mileageLocks),
      fuelPaid: trip.fuelPaid,
      fuelLitres: trip.fuelLitres == null ? null : num(trip.fuelLitres),
      fuelPrice: trip.fuelPrice == null ? null : num(trip.fuelPrice),
      paidAmount,
      paidOn: isoDate(latest?.paidOn),
      mode,
      reference,
      proofBatchId: batch?.proofFileId ? batch.id : "",
      paidBy: latest?.paidBy.name || "",
      paid: paidAmount > 0 && net === 0,
      hasPayment: trip.payments.length > 0,
      truckId: trip.truckId,
      driverName: trip.driver?.name || trip.truck?.driver?.name || "",
      net,
      open: trip.open,
      fuelPending: trip.fuelPending as { litres?: number; price?: number; receipt?: string } | null,
      containerId: trip.containerId,
      eirAttached: Boolean(trip.containerId && eirReady.has(eirSlot(trip.containerId))),
      emptyReturn: emptyReturnLabel({ containerId: trip.containerId, eirAttached: Boolean(trip.containerId && eirReady.has(eirSlot(trip.containerId))), cargoType: trip.cargoType }),
      pumpFuelBlock: "",
    };
  });
  const wantedOwner = ownerKey(filters.owner);
  const matches = (row: (typeof rows)[number], owner: boolean) => {
    if (filters.client && row.client !== filters.client) return false;
    if (filters.truck && !row.truck.toLowerCase().includes(filters.truck.toLowerCase()) && !row.truckLabel.toLowerCase().includes(filters.truck.toLowerCase())) return false;
    if (owner && filters.owner && row.owner !== filters.owner && row.ownerKey !== wantedOwner && row.ownerKey !== filters.owner) return false;
    if (filters.destination && row.destination.toLowerCase() !== filters.destination.toLowerCase()) return false;
    if (filters.bl && row.blNumber.toLowerCase() !== filters.bl.toLowerCase()) return false;
    if (filters.status === "paid" && !row.paid) return false;
    if (filters.status === "unpaid" && row.paid) return false;
    return true;
  };
  const listed = rows.filter((row) => matches(row, false));
  const filtered = listed.filter((row) => matches(row, true));
  const groups = new Map<string, { key: string; owner: string; trips: number; containers: number; owed: number }>();
  for (const row of listed) {
    const current = groups.get(row.ownerKey) || { key: row.ownerKey, owner: row.owner, trips: 0, containers: 0, owed: 0 };
    if (current.owner === current.owner.toUpperCase() && row.owner !== row.owner.toUpperCase()) current.owner = row.owner;
    current.trips += 1;
    current.containers += row.container === "—" ? 0 : 1;
    current.owed = moneyRound(current.owed + row.net);
    groups.set(row.ownerKey, current);
  }
  const alerts = await prisma.officeAlert.findMany({ where: { module: "TRANSPORT", status: "OPEN" } });
  for (const row of rows) {
    if (row.cargoType !== "LOOSE" || row.paid) continue;
    const summary = await pumpFuelForLoose(row.truck, row.blNumber);
    if (summary && !pumpFuelAccounted({ fuelPaid: row.fuelPaid, fuelLitres: row.fuelLitres, fuelPrice: row.fuelPrice, fuelTotal: row.fuel }, summary)) {
      row.pumpFuelBlock = pumpFuelPaymentMessage(summary);
    }
  }
  return { month: key, from: `${key}-01`, to: `${key}-${String(last).padStart(2, "0")}`, groups: [...groups.values()].sort((a, b) => a.owner.localeCompare(b.owner)), rows: filtered, all: rows, alertBl: new Set(alerts.map((alert) => alert.blId)) };
}

export async function payTrips(actor: Principal, ids: string[], input: { paidOn?: string; mode?: string; amount?: string; chequeNumber?: string; confirmation?: string; upload?: { bytes: Buffer; mimeType: string; fileName: string } | null }) {
  if (!canPayTransport(actor)) throw new OfficeError("You cannot record transport payments", 403);
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (!unique.length) throw new OfficeError("Select a trip");
  const paidOn = day(input.paidOn);
  if (!paidOn) throw new OfficeError("Payment date is required");
  const proofIssues = paymentProofIssues({ mode: input.mode || "", chequeNumber: input.chequeNumber, confirmation: input.confirmation, hasProof: Boolean(input.upload) });
  if (proofIssues.length) throw new OfficeError(proofIssues[0]);
  const mode = (input.mode || "").toUpperCase();
  const trips = await prisma.trip.findMany({
    where: { id: { in: unique }, ...ACTIVE_TRIP },
    include: { payments: true, container: true, truck: true, bl: { select: { blNumber: true } } },
  });
  if (trips.length !== unique.length) throw new OfficeError("A selected trip was not found", 404);
  await assertTripEirs(trips);
  await assertPumpFuelAccounted(trips);
  const lines = trips.map((trip) => {
    const paid = trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0);
    const amount = netOwed({ base: num(trip.baseRate), extra: num(trip.extraTransport), fuel: num(trip.fuelTotal), mileage: mileageDeduction(trip), paid });
    return { trip, amount };
  });
  if (lines.some((line) => !(line.amount > 0))) throw new OfficeError("A selected trip is already paid");
  const total = moneyRound(lines.reduce((sum, line) => sum + line.amount, 0));
  const amountIssue = fullPaymentIssue(Number(input.amount), total);
  if (amountIssue) throw new OfficeError(amountIssue);
  const chequeNumber = mode === "CHEQUE" ? (input.chequeNumber || "").trim() : "";
  const reference = mode === "ONLINE" ? (input.confirmation || "").trim() : chequeNumber;
  let proofFileId: string | null = null;
  if (input.upload) {
    try {
      const stored = await saveUpload({ bytes: input.upload.bytes, mimeType: input.upload.mimeType, fileName: input.upload.fileName, uploadedById: actor.id });
      proofFileId = stored.id;
    } catch (error) {
      throw new OfficeError(error instanceof Error ? error.message : "Could not store the proof");
    }
  }
  const batch = await prisma.tripPaymentBatch.create({
    data: {
      paidOn,
      mode,
      chequeNumber,
      reference,
      total,
      proofFileId,
      paidById: actor.id,
      payments: { create: lines.map((line) => ({ tripId: line.trip.id, amount: line.amount, paidOn, method: mode, note: reference, paidById: actor.id })) },
    },
  });
  for (const line of lines) {
    await prisma.trip.update({ where: { id: line.trip.id }, data: { netOwed: 0 } });
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "Trip",
      entityId: line.trip.id,
      blId: line.trip.blId,
      module: "TRANSPORT",
      moneyRecord: true,
      summary: `Transport payment recorded by ${actor.name}. ${line.trip.truck?.registration || "No truck"} ${line.trip.container?.number || ""}. KSh ${line.amount.toLocaleString("en-KE")} of batch ${total.toLocaleString("en-KE")}. ${mode}${chequeNumber ? ` ${chequeNumber}` : ""}.`,
      before: { netOwed: line.amount, paid: false },
      after: { netOwed: 0, paid: true, amount: line.amount, batchId: batch.id, mode, total, paidOn: input.paidOn, paidBy: actor.name },
    });
  }
}

const PAY_ROLES = ["ACCOUNTANT", "DELIVERY", "UPDATES", "EMPTY", "CUSTOMS", "TRANSPORT_CLERK"];

export async function listTransportPayRoles(): Promise<{ key: string; name: string; on: boolean }[]> {
  const roles = await prisma.role.findMany({ where: { key: { in: PAY_ROLES } }, include: { grants: true } });
  return PAY_ROLES.map((key) => {
    const role = roles.find((item) => item.key === key);
    return { key, name: role?.name || key, on: Boolean(role?.grants.some((grant) => grant.key === TRANSPORT_PAY)) };
  });
}

export async function setTransportPayGrant(actor: Principal, roleKey: string, enabled: boolean) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can change transport payments", 403);
  const role = await prisma.role.findUnique({ where: { key: roleKey } });
  if (!role) throw new OfficeError("Choose a role");
  if (enabled) {
    await prisma.roleGrant.upsert({
      where: { roleId_key: { roleId: role.id, key: TRANSPORT_PAY } },
      update: {},
      create: { roleId: role.id, key: TRANSPORT_PAY },
    });
  } else {
    await prisma.roleGrant.deleteMany({ where: { roleId: role.id, key: TRANSPORT_PAY } });
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Role",
    entityId: role.id,
    module: "ADMIN",
    summary: `transport.pay for ${roleKey}: ${enabled ? "granted" : "removed"} by ${actor.name}`,
  });
}

export async function updateTripAmounts(actor: Principal, tripId: string, input: { base: string; extra: string; fuel: string; driverMileage?: string; driverMileageAmount?: string }) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { payments: true, truck: true, container: true } });
  if (!trip || trip.deletedAt) throw new OfficeError("Trip not found", 404);
  const paid = trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0);
  if (paid > 0) throw new OfficeError("A paid trip cannot be edited");
  const nairobi = isNairobiDestination(trip.destinationName);
  const issue = tripAmountIssue({ base: input.base, extra: input.extra, fuel: input.fuel, nairobi });
  if (issue) throw new OfficeError(issue);
  const base = moneyRound(Number(input.base));
  const extra = moneyRound(Number(input.extra));
  const fuel = moneyRound(Number(input.fuel));
  const stored = storedDriverMileage(trip);
  const locked = await truckHasMileageLock(trip.truck);
  const mileage = parseEditedDriverMileage(
    { driverMileage: input.driverMileage, driverMileageAmount: input.driverMileageAmount },
    stored,
    { locked, admin: isAdmin(actor) || isSuperAdmin(actor) },
  );
  if ("error" in mileage) throw new OfficeError(mileage.error);
  const listed = await prisma.tripRate.findFirst({ where: { nameKey: cityKey(trip.destinationName), active: true } });
  const listedAmount = listed?.amount == null ? null : num(listed.amount);
  const own = ownTruck(trip.truck?.ownerCompany) || Boolean(trip.truck?.ownFleet);
  const before = { base: num(trip.baseRate), extra: num(trip.extraTransport), fuel: num(trip.fuelTotal), driverMileage: stored.yes, driverMileageAmount: stored.amount, net: num(trip.netOwed) };
  const net = netOwed({ base, extra, fuel, mileage: mileage.amount, paid: 0 });
  await prisma.trip.update({
    where: { id: trip.id },
    data: {
      baseRate: base,
      baseRateOverridden: rateOverridden(listedAmount, base),
      extraTransport: extra,
      transporterExtra: own || nairobi ? 0 : extra,
      fuelPaid: fuel > 0,
      fuelTotal: fuel,
      fuelPending: Prisma.DbNull,
      driverMileage: mileage.yes,
      driverMileageAmount: mileage.amount,
      netOwed: net,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Trip",
    entityId: trip.id,
    blId: trip.blId,
    module: "TRANSPORT",
    moneyRecord: true,
    summary: `Trip amounts corrected for ${trip.container?.number || trip.id}: base ${before.base} → ${base}, extra ${before.extra} → ${extra}, fuel ${before.fuel} → ${fuel}, driver mileage ${before.driverMileage ? before.driverMileageAmount : "No"} → ${mileage.yes ? mileage.amount : "No"}, net owed ${before.net} → ${net}`,
    before,
    after: { base, extra, fuel, driverMileage: mileage.yes, driverMileageAmount: mileage.amount, net },
  });
}

async function pumpForTrip(trip: { cargoType?: string | null; container: { number: string } | null; truck: { registration: string } | null; bl?: { blNumber: string } | null; blId?: string }) {
  if (fuelCargoType(trip.cargoType) === "LOOSE") {
    const blNumber = trip.bl?.blNumber || (trip.blId ? (await prisma.billOfLading.findUnique({ where: { id: trip.blId }, select: { blNumber: true } }))?.blNumber : "") || "";
    return pumpFuelForLoose(trip.truck?.registration || "", blNumber);
  }
  return trip.container?.number ? pumpFuelForContainer(trip.container.number) : null;
}

async function assertPumpFuelAccounted(trips: { fuelPaid: boolean; fuelLitres: { toString(): string } | number | null; fuelPrice: { toString(): string } | number | null; fuelTotal: { toString(): string } | number | null; cargoType?: string | null; container: { number: string } | null; truck: { registration: string } | null; blId?: string; bl?: { blNumber: string } | null }[]) {
  for (const trip of trips) {
    const pump = await pumpForTrip(trip);
    if (!pumpFuelAccounted({ fuelPaid: trip.fuelPaid, fuelLitres: num(trip.fuelLitres), fuelPrice: num(trip.fuelPrice), fuelTotal: num(trip.fuelTotal) }, pump)) {
      throw new OfficeError(pumpFuelPaymentMessage(pump!));
    }
  }
}

export async function applyPumpFuel(actor: Principal, tripId: string) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { payments: true, container: true, truck: true, bl: { select: { blNumber: true } } } });
  if (!trip || trip.deletedAt) throw new OfficeError("Trip not found", 404);
  const paid = trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0);
  if (paid > 0) throw new OfficeError("A paid trip cannot be edited");
  const pump = await pumpForTrip(trip);
  if (!pump) throw new OfficeError(fuelCargoType(trip.cargoType) === "LOOSE" ? "This truck and Loose Cargo BL have no pump fuel record." : "This container has no pump fuel record.");
  await applyFuel(trip.id, { litres: pump.litres, price: pump.pricePerLitre, receipt: trip.fuelReceipt || "PUMP", paid: true }, num(trip.baseRate), num(trip.extraTransport), mileageDeduction(trip));
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Trip", entityId: trip.id, blId: trip.blId, module: "TRANSPORT", moneyRecord: true, summary: `Pump fuel applied: ${pump.litres} L at KES ${pump.pricePerLitre}` });
}

async function assertTripEirs(trips: { containerId: string | null; cargoType?: string | null }[]) {
  const ids = trips.map((trip) => trip.containerId).filter((id): id is string => Boolean(id));
  const files = ids.length
    ? await prisma.attachment.findMany({ where: { slotKey: { in: ids.map((id) => eirSlot(id)) }, superseded: false, missingNote: null }, select: { slotKey: true } })
    : [];
  const ready = new Set(files.map((file) => file.slotKey));
  for (const trip of trips) {
    const issue = eirPaymentIssue({ containerId: trip.containerId, hasEir: Boolean(trip.containerId && ready.has(eirSlot(trip.containerId))), cargoType: trip.cargoType });
    if (issue) throw new OfficeError(issue);
  }
}

export async function closeTrip(actor: Principal, tripId: string) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, select: { id: true, deletedAt: true } });
  if (!trip || trip.deletedAt) throw new OfficeError("Trip not found", 404);
  await prisma.trip.update({ where: { id: tripId }, data: { open: false, status: "DELIVERED", closedAt: new Date() } });
}

export async function requestFuelChange(actor: Principal, tripId: string, input: Record<string, string>) {
  assertTransport(actor);
  const trip = await prisma.trip.findUnique({ where: { id: tripId } });
  if (!trip || trip.deletedAt) throw new OfficeError("Trip not found", 404);
  const litres = num(input.fuelLitres);
  const price = num(input.fuelPrice);
  const receipt = text(input, "fuelReceipt");
  if (input.fuelPaid === "yes" && (!(litres > 0) || !(price > 0) || !receipt)) throw new OfficeError("Litres, price per litre and the receipt number are required when fuel is paid");
  const pending = { litres, price, receipt, paid: input.fuelPaid === "yes", byId: actor.id };
  if (isAdmin(actor)) {
    const truck = trip.truckId ? await prisma.truck.findUnique({ where: { id: trip.truckId } }) : null;
    await applyFuel(trip.id, pending, num(trip.baseRate), num(trip.extraTransport), mileageDeduction(trip));
    return;
  }
  await prisma.trip.update({ where: { id: tripId }, data: { fuelPending: pending } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Trip", entityId: tripId, blId: trip.blId, module: "TRANSPORT", summary: "Fuel change waiting for a manager" });
}

async function applyFuel(tripId: string, pending: { litres: number; price: number; receipt: string; paid: boolean }, base: number, extra: number, mileage = 0) {
  const fuel = pending.paid ? fuelCharge(pending.litres, pending.price) : 0;
  const already = await prisma.tripPayment.aggregate({ where: { tripId }, _sum: { amount: true } });
  await prisma.trip.update({
    where: { id: tripId },
    data: {
      fuelPaid: pending.paid,
      fuelLitres: pending.paid ? pending.litres : null,
      fuelPrice: pending.paid ? pending.price : null,
      fuelReceipt: pending.receipt || null,
      fuelTotal: fuel,
      fuelPending: Prisma.DbNull,
      netOwed: netOwed({ base, extra, fuel, mileage, paid: num(already._sum.amount) }),
    },
  });
}

export async function decideFuel(actor: Principal, tripId: string, approve: boolean) {
  if (!isAdmin(actor)) throw new OfficeError("A manager has to approve a fuel change", 403);
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { truck: true } });
  if (!trip || trip.deletedAt) throw new OfficeError("Trip not found", 404);
  if (!trip.fuelPending) throw new OfficeError("There is no fuel change waiting");
  if (!approve) {
    await prisma.trip.update({ where: { id: tripId }, data: { fuelPending: Prisma.DbNull } });
    return;
  }
  const pending = trip.fuelPending as { litres: number; price: number; receipt: string; paid: boolean };
  await applyFuel(trip.id, pending, num(trip.baseRate), num(trip.extraTransport), mileageDeduction(trip));
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Trip", entityId: tripId, blId: trip.blId, module: "TRANSPORT", summary: "Fuel change approved" });
}

export async function syncTransportAlerts() {
  const bls = await prisma.billOfLading.findMany({
    where: { trips: { some: { containerId: { not: null }, ...ACTIVE_TRIP } }, cargoType: "CONTAINERISED" },
    include: { consignee: true, containers: true, trips: { where: ACTIVE_TRIP } },
  });
  const today = nairobiToday();
  for (const bl of bls) {
    const loadedIds = new Set(bl.trips.map((trip) => trip.containerId).filter(Boolean));
    const dates = bl.trips.map((trip) => isoDate(trip.loadingDate)).filter(Boolean).sort() as string[];
    const first = dates[0];
    if (!first) continue;
    const sizes = [...new Set(bl.containers.map((container) => container.size))];
    const message = transportGapMessage({
      consignee: bl.consignee.name,
      blNumber: bl.blNumber,
      size: sizes.length === 1 ? sizes[0] : "mixed",
      total: bl.containers.length,
      loaded: bl.containers.filter((container) => loadedIds.has(container.id)).length,
      days: Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000)),
    });
    const existing = await prisma.officeAlert.findFirst({ where: { module: "TRANSPORT", kind: "PARTIAL_LOAD", blId: bl.id }, orderBy: { createdAt: "desc" } });
    if (message && !existing) {
      await prisma.officeAlert.create({ data: { module: "TRANSPORT", kind: "PARTIAL_LOAD", blId: bl.id, message, status: "OPEN" } });
    } else if (message && existing?.status === "OPEN" && existing.message !== message) {
      await prisma.officeAlert.update({ where: { id: existing.id }, data: { message } });
    }
  }
}

export async function transportAlerts() {
  await syncTransportAlerts();
  return prisma.officeAlert.findMany({ where: { module: "TRANSPORT" }, include: { bl: { include: { containers: { select: { size: true, containerType: true } } } } }, orderBy: { createdAt: "desc" } });
}

export async function resolveAlert(actor: Principal, id: string, module: "TRANSPORT" | "EMPTY") {
  if (module === "TRANSPORT") assertTransport(actor);
  else assertEmpty(actor);
  await prisma.officeAlert.update({ where: { id }, data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: actor.id } });
}

export async function saveGuaranteeDetails(actor: Principal, blId: string, input: { number?: string; depot?: string; expiry?: string }) {
  const allowed = isAdmin(actor) || actor.permissions.DELIVERY.edit || actor.permissions.CLEARING.edit;
  if (!allowed) throw new OfficeError("You do not have access to this module", 403);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { doRecord: true } });
  if (!bl) throw new OfficeError("BL not found", 404);
  const data = {
    guaranteeNumber: input.number?.trim() || null,
    guaranteeDepot: input.depot?.trim() || null,
    guaranteeExpiry: input.expiry ? day(input.expiry) : bl.doRecord?.guaranteeExpiry ?? null,
  };
  await prisma.doRecord.upsert({ where: { blId }, create: { blId, ...data }, update: data });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "DoRecord", entityId: blId, blId, module: "DELIVERY", summary: "Guarantee details saved" });
}

type EmptyContainer = {
  id: string;
  number: string;
  size: string;
  specialTag?: string | null;
  returned: boolean;
  offloaded: string | null;
  dropped: string | null;
  depot: string;
  eirNumber: string;
  hasEir: boolean;
  truck: string;
  driver: string;
  loadingDate: string | null;
  detention: ReturnType<typeof detentionBill>;
};

export async function emptyBoard(actor: Principal) {
  assertEmpty(actor);
  const { rows, freeDays, depots } = await loadEmptyRows();
  const alerts = await prisma.officeAlert.findMany({ where: { module: "EMPTY" }, include: { bl: { include: { consignee: true } } }, orderBy: { createdAt: "desc" } });
  return {
    fresh: rows.filter((row) => !row.allDropped),
    confirmed: rows.filter((row) => row.allDropped),
    release: rows.filter((row) => row.allDropped && !row.released),
    alerts,
    depots,
    freeDays,
    openAlerts: new Set(alerts.filter((alert) => alert.status === "OPEN").map((alert) => alert.blId)),
  };
}

type EmptyAlertRow = {
  id: string;
  consignee: string;
  blNumber: string;
  client: string;
  guaranteeExpiry: string | null;
  daysLeft: number | null;
  containers: EmptyContainer[];
};

function emptyAlertKey(kind: string, blId: string | null | undefined, containerId: string | null | undefined) {
  return `${kind}:${blId || ""}:${containerId || ""}`;
}

export async function syncEmptyAlerts(rows: EmptyAlertRow[], today: string, freeDays: number) {
  const existing = await prisma.officeAlert.findMany({
    where: { module: "EMPTY", kind: { in: ["GUARANTEE", "NO_DROP", "DETENTION"] } },
    orderBy: { createdAt: "desc" },
  });
  const latest = new Map<string, (typeof existing)[number]>();
  for (const alert of existing) {
    const key = emptyAlertKey(alert.kind, alert.blId, alert.containerId);
    if (!latest.has(key)) latest.set(key, alert);
  }
  const creates: { module: string; kind: string; blId: string; containerId: string; message: string; status: string }[] = [];
  const updates: { id: string; message: string }[] = [];
  for (const row of rows) {
    for (const container of row.containers) {
      if (row.guaranteeExpiry && !container.hasEir) {
        const days = row.daysLeft ?? 99;
        if (days <= 3) {
          const message = days < 0
            ? `${row.consignee}, BL ${row.blNumber}: guarantee expired. Upload the EIR for ${container.number}.`
            : days === 0
              ? `${row.consignee}, BL ${row.blNumber}: guarantee expires today. Upload the EIR for ${container.number}.`
              : `${row.consignee}, BL ${row.blNumber}: guarantee expires in ${days} days. Upload the EIR for ${container.number}.`;
          const found = latest.get(emptyAlertKey("GUARANTEE", row.id, container.id));
          if (!found) creates.push({ module: "EMPTY", kind: "GUARANTEE", blId: row.id, containerId: container.id, message, status: "OPEN" });
          else if (found.status === "OPEN" && found.message !== message) updates.push({ id: found.id, message });
        }
      }
      if (container.loadingDate && !container.returned) {
        const since = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${container.loadingDate}T00:00:00Z`)) / 86400000);
        if (since >= freeDays) {
          const message = `${row.consignee}, BL ${row.blNumber}: ${container.number} was loaded and has not been dropped for ${since} days.`;
          const found = latest.get(emptyAlertKey("NO_DROP", row.id, container.id));
          if (!found) creates.push({ module: "EMPTY", kind: "NO_DROP", blId: row.id, containerId: container.id, message, status: "OPEN" });
        }
      }
      if (container.detention) {
        const message = detentionBanner({ container: container.number, client: row.client, size: container.size, days: container.detention.days, rate: container.detention.rate, total: container.detention.total });
        const found = latest.get(emptyAlertKey("DETENTION", row.id, container.id));
        if (!found) creates.push({ module: "EMPTY", kind: "DETENTION", blId: row.id, containerId: container.id, message, status: "OPEN" });
        else if (found.status === "OPEN" && found.message !== message) updates.push({ id: found.id, message });
      }
    }
  }
  if (creates.length) await prisma.officeAlert.createMany({ data: creates });
  for (const update of updates) {
    await prisma.officeAlert.update({ where: { id: update.id }, data: { message: update.message } });
  }
  return { created: creates.length, updated: updates.length, lookedUp: existing.length };
}

async function sendDetentionSms(rows: { containers: EmptyContainer[]; client: string }[], today: string) {
  const due = rows.flatMap((row) => row.containers.filter((container) => container.detention).map((container) => ({ container, client: row.client })));
  if (!due.length) return;
  const recipients = await prisma.smsRecipient.findMany({ where: { active: true } });
  const keys = due.map((item) => `detention:${item.container.id}`);
  const previous = await prisma.smsOutbox.findMany({
    where: { subjectKey: { in: keys }, status: { in: ["SENT", "LOGGED"] } },
    orderBy: { createdAt: "desc" },
  });
  const lastByKey = new Map<string, (typeof previous)[number]>();
  for (const row of previous) {
    if (row.subjectKey && !lastByKey.has(row.subjectKey)) lastByKey.set(row.subjectKey, row);
  }
  for (const item of due) {
    const subjectKey = `detention:${item.container.id}`;
    const last = lastByKey.get(subjectKey);
    if (!smsDue(last ? isoDate(last.createdAt) : null, today)) continue;
    const body = smsText(detentionBanner({
      container: item.container.number,
      client: item.client,
      size: item.container.size,
      days: item.container.detention!.days,
      rate: item.container.detention!.rate,
      total: item.container.detention!.total,
    }));
    for (const recipient of recipients) {
      const result = await sendSms({ to: recipient.phone, body });
      await prisma.smsOutbox.create({ data: { phone: recipient.phone, body, status: result.status, kind: "DETENTION", subjectKey, detail: result.detail } });
    }
  }
}

async function loadEmptyRows() {
  const settings = await getSettings();
  const freeDays = settings.emptyDropDays > 0 ? settings.emptyDropDays : DEFAULT_DROP_DAYS;
  const today = nairobiToday();
  const bls = await prisma.billOfLading.findMany({
    where: {
      cargoType: "CONTAINERISED",
      OR: [
        { trips: { some: ACTIVE_TRIP } },
        { containers: { some: { emptyReturn: { isNot: null } } } },
        { payments: { some: { kind: "DO", status: "APPROVED" } } },
      ],
    },
    include: {
      consignee: true,
      shippingLine: true,
      doRecord: true,
      containers: { include: { emptyReturn: true, trips: { where: ACTIVE_TRIP, include: { truck: true, driver: true } } } },
      attachments: true,
      trips: { where: ACTIVE_TRIP },
    },
    orderBy: { blNumber: "asc" },
  });
  const depots = await prisma.depot.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const rows = bls.filter((bl) => bl.containers.length > 0).map((bl) => {
    const containers: EmptyContainer[] = bl.containers.map((container) => {
      const trip = container.trips[0];
      const hasEir = bl.attachments.some((file) => file.slotKey === eirSlot(container.id) && !file.superseded && !file.missingNote);
      const returned = containerReturned({
        dateReturned: isoDate(container.emptyReturn?.dateReturned),
        confirmedBy: container.emptyReturn?.confirmedBy,
        hasEir,
        depot: container.emptyReturn?.depot,
        dropConfirmed: Boolean(container.emptyReturn?.dropConfirmed),
      });
      const loadingDate = isoDate(trip?.loadingDate);
      return {
        id: container.id,
        number: container.number,
        size: container.size,
        specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg }),
        returned,
        offloaded: isoDate(container.emptyReturn?.offloadedDate),
        dropped: isoDate(container.emptyReturn?.dateReturned),
        depot: container.emptyReturn?.depot || "",
        eirNumber: container.emptyReturn?.eirNumber || "",
        hasEir,
        truck: trip?.truck?.registration || "",
        driver: trip?.driver?.name || "",
        loadingDate,
        detention: detentionBill({ size: container.size, loadingDate: loadingDate || "", today, dropped: returned, freeDays }),
      };
    });
    const returned = containers.filter((container) => container.returned).length;
    const expiry = isoDate(bl.doRecord?.guaranteeExpiry);
    const daysLeft = expiry ? Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) : null;
    return {
      id: bl.id,
      blNumber: bl.blNumber,
      containerBadge: containerSummary(bl.containers),
      client: clientLabel(bl.officeClient, bl.officeClientOther),
      consignee: bl.consignee.name,
      shippingLine: bl.shippingLine?.name || "—",
      progress: returnProgress(returned, containers.length),
      returned,
      total: containers.length,
      allDropped: containers.length > 0 && returned === containers.length,
      released: Boolean(bl.doRecord?.guaranteeReleased),
      releasedAt: isoDate(bl.doRecord?.guaranteeReleasedAt),
      guaranteeNumber: bl.doRecord?.guaranteeNumber || "",
      guaranteeDepot: bl.doRecord?.guaranteeDepot || "",
      guaranteeExpiry: expiry,
      tone: daysLeft == null ? "ink" : guaranteeTone(daysLeft),
      daysLeft,
      containers,
      hasGuarantee: bl.attachments.some((file) => file.slotKey === GUARANTEE_SLOT && !file.superseded && !file.missingNote),
    };
  });
  return { rows, today, freeDays, depots };
}

export async function runEmptyReturnJobs() {
  const started = Date.now();
  const { rows, today, freeDays } = await loadEmptyRows();
  const alerts = await syncEmptyAlerts(rows, today, freeDays);
  await sendDetentionSms(rows, today);
  console.info(`empty-return jobs ${Date.now() - started}ms alerts+${alerts.created}/~${alerts.updated}`);
  return alerts;
}

export async function saveEmptyDrop(actor: Principal, input: Record<string, string>) {
  assertEmpty(actor);
  if (!actor.permissions.EMPTY.edit) throw new OfficeError("You do not have access to this module", 403);
  const container = await prisma.container.findUnique({ where: { id: input.containerId }, include: { emptyReturn: true, bl: { include: { doRecord: true } } } });
  if (!container) throw new OfficeError("Container not found", 404);
  const offloaded = day(input.offloadedDate);
  const dropped = (input.dateReturned || "").slice(0, 10);
  const depot = text(input, "depot");
  const eirNumber = text(input, "eirNumber");
  if (dropped) {
    if (!eirNumber) throw new OfficeError("The EIR number is required before a container can be marked dropped");
    const photo = await prisma.attachment.findFirst({ where: { blId: container.blId, slotKey: eirSlot(container.id), superseded: false, missingNote: null } });
    if (!photo) throw new OfficeError("The EIR photo is required before a container can be marked dropped");
    if (!depot) throw new OfficeError("Depot is required");
  }
  await prisma.containerReturn.upsert({
    where: { containerId: container.id },
    create: {
      containerId: container.id,
      offloadedDate: offloaded,
      dateReturned: dropped ? day(dropped) : null,
      depot: depot || null,
      eirNumber: eirNumber || null,
      confirmedBy: dropped ? actor.name : null,
      dropConfirmed: Boolean(dropped),
      deadline: container.bl.doRecord?.guaranteeExpiry || null,
    },
    update: {
      offloadedDate: offloaded,
      dateReturned: dropped ? day(dropped) : null,
      depot: depot || null,
      eirNumber: eirNumber || null,
      confirmedBy: dropped ? actor.name : container.emptyReturn?.confirmedBy,
      dropConfirmed: Boolean(dropped),
    },
  });
  if (dropped) await prisma.trip.updateMany({ where: { containerId: container.id, open: true, ...ACTIVE_TRIP }, data: { open: false, status: "DELIVERED", closedAt: new Date() } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Container", entityId: container.id, blId: container.blId, module: "EMPTY", summary: dropped ? `Empty dropped for ${container.number}` : `Empty details saved for ${container.number}` });
}

export async function releaseGuarantee(actor: Principal, blId: string, date: string) {
  assertEmpty(actor);
  if (!actor.permissions.EMPTY.edit) throw new OfficeError("You do not have access to this module", 403);
  const when = day(date);
  if (!when) throw new OfficeError("The release date is required");
  await prisma.doRecord.upsert({
    where: { blId },
    create: { blId, guaranteeReleased: true, guaranteeReleasedAt: when },
    update: { guaranteeReleased: true, guaranteeReleasedAt: when },
  });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "DoRecord", entityId: blId, blId, module: "EMPTY", summary: "Guarantee released" });
}

export async function logGuaranteeDownload(actor: Principal, blId: string, truckPlate: string, action: "downloaded" | "shared" = "downloaded") {
  assertEmpty(actor);
  const plate = truckPlate.trim();
  if (!plate) throw new OfficeError("Enter the truck that is collecting the guarantee");
  const file = await prisma.attachment.findFirst({
    where: { blId, slotKey: GUARANTEE_SLOT, superseded: false, missingNote: null },
    include: { storedFile: true, bl: { select: { blNumber: true, consignee: { select: { name: true } }, doRecord: { select: { guaranteeNumber: true } } } } },
    orderBy: { version: "desc" },
  });
  if (!file?.storedFile) throw new OfficeError("No guarantee copy is stored on this file", 404);
  await prisma.guaranteeDownload.create({ data: { blId, userId: actor.id, userName: actor.name, truckPlate: plate, action } });
  return {
    ...file,
    fileName: guaranteeShareFileName({
      consignee: file.bl.consignee.name,
      blNumber: file.bl.blNumber,
      guaranteeNumber: file.bl.doRecord?.guaranteeNumber,
      truckPlate: plate,
    }),
  };
}

export async function emptyFile(actor: Principal, id: string) {
  const board = await emptyBoard(actor);
  const row = [...board.fresh, ...board.confirmed].find((item) => item.id === id);
  if (!row) return null;
  const downloads = await prisma.guaranteeDownload.findMany({ where: { blId: id }, orderBy: { at: "desc" } });
  return { row, downloads, depots: board.depots, freeDays: board.freeDays };
}

export async function saveDepot(actor: Principal, name: string) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can edit depots", 403);
  const clean = name.trim();
  if (!clean) throw new OfficeError("Depot name is required");
  await prisma.depot.upsert({ where: { name: clean }, create: { name: clean }, update: { active: true } });
}

export async function archiveDepot(actor: Principal, id: string, reason = "") {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can edit depots", 403);
  const depot = await prisma.depot.findUnique({ where: { id } });
  if (!depot || !depot.active) throw new OfficeError("Depot not found", 404);
  if (!isSuperAdmin(actor)) {
    await requestRecordDeletion(actor, "Depot", depot.id, depot.name, reason);
    return "requested" as const;
  }
  await prisma.depot.update({ where: { id }, data: { active: false } });
  await writeAudit({ userId: actor.id, action: "DELETE", entity: "Depot", entityId: id, module: "ADMIN", summary: `Removed depot ${depot.name}. By ${actor.name}.` });
  return "removed" as const;
}

export async function saveDropDays(actor: Principal, days: number) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can change this setting", 403);
  if (!Number.isFinite(days) || days < 1) throw new OfficeError("Enter the number of days");
  const current = await getSettings();
  await prisma.setting.upsert({
    where: { key: "app" },
    create: { key: "app", value: { ...current, emptyDropDays: days } },
    update: { value: { ...current, emptyDropDays: days } },
  });
}

export async function saveSmsRecipient(actor: Principal, name: string, phone: string) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can edit SMS recipients", 403);
  const cleanPhone = phone.replace(/\s+/g, "");
  if (!name.trim() || !cleanPhone) throw new OfficeError("Name and phone are required");
  await prisma.smsRecipient.upsert({ where: { phone: cleanPhone }, create: { name: name.trim(), phone: cleanPhone }, update: { name: name.trim(), active: true } });
}

export async function archiveSmsRecipient(actor: Principal, id: string, reason = "") {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can edit SMS recipients", 403);
  const person = await prisma.smsRecipient.findUnique({ where: { id } });
  if (!person || !person.active) throw new OfficeError("Recipient not found", 404);
  if (!isSuperAdmin(actor)) {
    await requestRecordDeletion(actor, "SmsRecipient", person.id, `${person.name} ${person.phone}`, reason);
    return "requested" as const;
  }
  await prisma.smsRecipient.update({ where: { id }, data: { active: false } });
  await writeAudit({ userId: actor.id, action: "DELETE", entity: "SmsRecipient", entityId: id, module: "ADMIN", summary: `Removed SMS recipient ${person.name}. By ${actor.name}.` });
  return "removed" as const;
}

export async function smsAdminData() {
  const [recipients, outbox] = await Promise.all([
    prisma.smsRecipient.findMany({ orderBy: { name: "asc" } }),
    prisma.smsOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return { recipients, outbox };
}

export async function globalFind(query: string) {
  const q = query.trim();
  if (!q) return [];
  const number = normaliseContainer(q);
  const bls = await prisma.billOfLading.findMany({
    where: {
      OR: [
        { blNumber: { contains: q, mode: "insensitive" } },
        { containers: { some: { number: { contains: number, mode: "insensitive" } } } },
      ],
    },
    include: {
      consignee: true,
      containers: { include: { emptyReturn: true, trips: { where: ACTIVE_TRIP, include: { truck: true, driver: true } } } },
      attachments: true,
      trips: { where: ACTIVE_TRIP, include: { truck: true, container: true } },
      doRecord: true,
    },
    take: 30,
  });
  return bls.map((bl) => ({
    id: bl.id,
    blNumber: bl.blNumber,
    consignee: bl.consignee.name,
    client: clientLabel(bl.officeClient, bl.officeClientOther),
    containers: bl.containers.map((container) => ({
      id: container.id,
      number: container.number,
      size: container.size,
      specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg }),
      eir: bl.attachments.find((file) => file.slotKey === eirSlot(container.id) && !file.superseded && !file.missingNote)?.id || "",
      truck: container.trips[0]?.truck?.registration || "",
      loading: isoDate(container.trips[0]?.loadingDate),
    })),
    guarantee: bl.attachments.find((file) => file.slotKey === GUARANTEE_SLOT && !file.superseded && !file.missingNote)?.id || "",
    trips: bl.trips.map((trip) => ({ id: trip.id, container: trip.container?.number || "", truck: trip.truck?.registration || "", destination: trip.destinationName, date: isoDate(trip.loadingDate) })),
  }));
}

export function progressText(loaded: number, total: number) {
  return loadingProgress(loaded, total);
}

export { destinationSuggestions };
