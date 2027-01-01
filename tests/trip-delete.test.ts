import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal, canDecideTripDelete, canDeleteTrip, canRequestTripDelete } from "../src/lib/permissions";
import {
  DUPLICATE_PENDING,
  FUEL_CONFIRM_REQUIRED,
  PAID_TRIP_DELETE_BLOCK,
  reasonIssue,
} from "../src/lib/trip-delete";
import { CONTAINER_DUPLICATE } from "../src/lib/transport";
import { fuelCharge, netOwed } from "../src/lib/transport";

const admin = makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" });
const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "super-1", name: "Super Admin" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk-1", name: "Clerk" });
const updates = makePrincipal(["UPDATES"], { id: "updates-1", name: "Updates" });
const viewer = makePrincipal(["READ_ONLY"], { id: "view-1", name: "Viewer" });

describe("trip delete permissions", () => {
  it("lets Admin, Super Admin and Owner delete a trip directly", () => {
    expect(canDeleteTrip(admin)).toBe(true);
    expect(canDeleteTrip(superAdmin)).toBe(true);
    expect(canDecideTripDelete(admin)).toBe(true);
    expect(canRequestTripDelete(admin)).toBe(false);
  });

  it("lets Transport staff request a delete and blocks everyone else", () => {
    expect(canRequestTripDelete(clerk)).toBe(true);
    expect(canDeleteTrip(clerk)).toBe(false);
    expect(canRequestTripDelete(updates)).toBe(false);
    expect(canDeleteTrip(viewer)).toBe(false);
    expect(canRequestTripDelete(viewer)).toBe(false);
  });
});

describe("trip delete rules", () => {
  it("requires a reason and names the paid-trip and fuel guards", () => {
    expect(reasonIssue("")).toMatch(/reason/i);
    expect(reasonIssue("Wrong truck recorded")).toBeNull();
    expect(PAID_TRIP_DELETE_BLOCK).toMatch(/paid trip/i);
    expect(FUEL_CONFIRM_REQUIRED).toMatch(/fuel/i);
  });
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    truck: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    driver: { findUnique: vi.fn(), create: vi.fn() },
    fuelRecord: { findMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    container: { findMany: vi.fn(async () => []) },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
    tripRate: { findFirst: vi.fn() },
    tripDeleteRequest: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    tripTruckChange: { updateMany: vi.fn() },
    billOfLading: { findMany: vi.fn() },
    officeAlert: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    fieldLoading: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ warningForTrip: vi.fn().mockResolvedValue(""), clearRegisteredTruckAlerts: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import {
  decideTripDelete,
  deleteTrip,
  previewTripDelete,
  requestTripDelete,
} from "../src/server/trip-delete";
import { listUnrecordedTrips, monthlyTrips, recordTrip } from "../src/server/transport-store";
import { pumpFuelForContainer } from "../src/server/fuel-store";

const unpaidTrip = {
  id: "trip-1",
  blId: "bl-1",
  truckId: "truck-1",
  driverId: "drv-1",
  cargoType: "CONTAINERIZED",
  fuelTotal: 0,
  fuelPending: null,
  outsideTransporter: null,
  loadingDate: new Date("2026-12-20T12:00:00.000Z"),
  baseRate: 145000,
  extraTransport: 0,
  closedAt: null,
  deletedAt: null,
  payments: [],
  truck: {
    id: "truck-1",
    registration: "KDV952R",
    ownerName: "Cargoking Express Ltd",
    transporterName: "Cargoking Express Ltd",
    truckCompany: "Cargoking Express Ltd",
    ownerCompany: "CARGOKING",
    ownerOther: null,
  },
  driver: { id: "drv-1", name: "Driver" },
  container: { number: "TEMU1536673" },
  bl: { id: "bl-1", blNumber: "281186794 30X20HC" },
};

const fuelRow = {
  id: "fuel-1",
  containerKey: "TEMU1536673",
  containerNumber: "TEMU1536673",
  containerPending: false,
  cargoType: "CONTAINERIZED",
  blNumber: "281186794 30X20HC",
  truckNumber: "KDV952R",
  truckOwner: "Cargoking Express Ltd",
  litres: 200,
  pricePerLitre: 185.5,
  totalCost: 37100,
  fuelingDate: "2026-12-20",
};

function mockHappyPath() {
  vi.mocked(prisma.trip.findUnique).mockResolvedValue(unpaidTrip as never);
  vi.mocked(prisma.trip.update).mockResolvedValue({ ...unpaidTrip, deletedAt: new Date() } as never);
  vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.tripDeleteRequest.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.tripDeleteRequest.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "del-1", ...data }) as never);
  vi.mocked(prisma.tripDeleteRequest.update).mockResolvedValue({ id: "del-1", status: "APPROVED" } as never);
  vi.mocked(prisma.tripDeleteRequest.updateMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.tripTruckChange.updateMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
    if (typeof fn === "function") return (fn as (tx: typeof prisma) => unknown)(prisma);
    return fn;
  });
}

describe("trip delete store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHappyPath();
  });

  it("shows the trip summary and linked fuel on the delete preview", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, fuelTotal: 37100 } as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([fuelRow] as never);
    const preview = await previewTripDelete(admin, "trip-1");
    expect(preview.container).toBe("TEMU1536673");
    expect(preview.truckPlate).toBe("KDV952R");
    expect(preview.fuel.linked).toBe(true);
    expect(preview.paid).toBe(false);
  });

  it("lets Admin delete an unpaid trip, keeps fuel records, cancels pending truck changes, and writes audit", async () => {
    const result = await deleteTrip(admin, { tripId: "trip-1", reason: "Wrong truck recorded" });
    expect(result.deleted).toBe(true);
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ deletedById: "admin-1", deleteReason: "Wrong truck recorded", open: false }),
    }));
    expect(prisma.fuelRecord.delete).not.toHaveBeenCalled();
    expect(prisma.fuelRecord.deleteMany).not.toHaveBeenCalled();
    expect(prisma.tripTruckChange.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tripId: "trip-1", status: "PENDING" },
      data: expect.objectContaining({ status: "CANCELLED" }),
    }));
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      entity: "Trip",
      action: "DELETE",
      summary: expect.stringContaining("Wrong truck recorded"),
    }));
  });

  it("blocks staff from deleting directly and blocks users without transport edit", async () => {
    await expect(deleteTrip(clerk, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toMatchObject({ status: 403 });
    await expect(requestTripDelete(updates, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toMatchObject({ status: 403 });
    await expect(deleteTrip(viewer, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toMatchObject({ status: 403 });
  });

  it("lets Transport staff request a delete and stops a second pending request", async () => {
    const saved = await requestTripDelete(clerk, { tripId: "trip-1", reason: "Container loaded on the wrong truck" });
    expect(saved.id).toBe("del-1");
    expect(prisma.tripDeleteRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tripId: "trip-1", requestedById: "clerk-1", container: "TEMU1536673" }),
    }));
    vi.mocked(prisma.tripDeleteRequest.findFirst).mockResolvedValue({ id: "del-1" } as never);
    await expect(requestTripDelete(clerk, { tripId: "trip-1", reason: "Again" })).rejects.toThrow(DUPLICATE_PENDING);
  });

  it("hard-blocks a paid trip for Admin delete, staff request and approval", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, payments: [{ id: "pay-1", amount: 145000 }] } as never);
    await expect(deleteTrip(admin, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toThrow(PAID_TRIP_DELETE_BLOCK);
    await expect(requestTripDelete(clerk, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toThrow(PAID_TRIP_DELETE_BLOCK);
    vi.mocked(prisma.tripDeleteRequest.findUnique).mockResolvedValue({
      id: "del-1",
      tripId: "trip-1",
      status: "PENDING",
      reason: "Wrong trip",
      container: "TEMU1536673",
    } as never);
    await expect(decideTripDelete(admin, { requestId: "del-1", decision: "APPROVE", confirmFuel: "yes" })).rejects.toThrow(PAID_TRIP_DELETE_BLOCK);
  });

  it("requires fuel confirmation before Admin deletes a trip with linked fuel", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, fuelTotal: 37100 } as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([fuelRow] as never);
    await expect(deleteTrip(admin, { tripId: "trip-1", reason: "Wrong trip" })).rejects.toThrow(FUEL_CONFIRM_REQUIRED);
    await deleteTrip(admin, { tripId: "trip-1", reason: "Wrong trip", confirmFuel: "yes" });
    expect(prisma.fuelRecord.delete).not.toHaveBeenCalled();
    expect(prisma.trip.update).toHaveBeenCalled();
  });

  it("approves a pending request with the same delete rules and can reject with a note", async () => {
    vi.mocked(prisma.tripDeleteRequest.findUnique).mockResolvedValue({
      id: "del-1",
      tripId: "trip-1",
      status: "PENDING",
      reason: "Wrong container recorded",
      container: "TEMU1536673",
    } as never);
    await decideTripDelete(admin, { requestId: "del-1", decision: "APPROVE" });
    expect(prisma.trip.update).toHaveBeenCalled();
    expect(prisma.tripDeleteRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "APPROVED" }),
    }));

    vi.mocked(prisma.trip.update).mockClear();
    await decideTripDelete(admin, { requestId: "del-1", decision: "REJECT", decisionNote: "Keep this trip" });
    expect(prisma.trip.update).not.toHaveBeenCalled();
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      entity: "TripDeleteRequest",
      summary: expect.stringContaining("Rejected"),
    }));
  });
});

describe("re-recording a deleted container", () => {
  const catalogRow = {
    id: "box-1",
    number: "TEMU1536673",
    size: "20FT",
    containerType: "GP",
    blId: "bl-1",
    bl: {
      blNumber: "281186794 30X20HC",
      officeClient: "KAISH",
      officeClientOther: null,
      consignee: { name: "KAISH" },
      containers: [{ id: "box-1", size: "20FT", containerType: "GP" }],
      trips: [],
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockHappyPath();
    vi.mocked(prisma.container.findMany).mockResolvedValue([catalogRow] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue({
      id: "truck-2",
      registration: "KAA111A",
      driverId: null,
      trips: [],
    } as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 145000 } as never);
    vi.mocked(prisma.trip.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "trip-new", ...data }) as never);
    vi.mocked(prisma.officeAlert.findMany).mockResolvedValue([] as never);
  });

  it("does not treat a soft-deleted trip as a duplicate container", async () => {
    vi.mocked(prisma.trip.findMany).mockImplementation(async (args: { where?: { deletedAt?: null; containerId?: unknown } }) => {
      if (args?.where && "containerId" in (args.where || {})) {
        expect(args.where?.deletedAt).toBeNull();
        return [] as never;
      }
      return [] as never;
    });
    await recordTrip(clerk, {
      container: "TEMU1536673",
      truck: "KAA111A",
      destination: "Nairobi",
      baseRate: "145000",
      loadingDate: "2026-12-21",
      driverMileage: "no",
    });
    expect(prisma.trip.create).toHaveBeenCalled();
  });

  it("still declines a live trip for the same container", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{ containerId: "box-1" }] as never);
    await expect(recordTrip(clerk, {
      container: "TEMU1536673",
      truck: "KAA111A",
      destination: "Nairobi",
      baseRate: "145000",
      loadingDate: "2026-12-21",
      driverMileage: "no",
    })).rejects.toThrow(CONTAINER_DUPLICATE);
  });

  it("deletes a trip with a linked container fuel record, then re-records the same container and fetches that fuel afresh", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, fuelTotal: 37100 } as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([fuelRow] as never);
    await deleteTrip(admin, { tripId: "trip-1", reason: "Wrong truck, re-enter afresh", confirmFuel: "yes" });
    expect(prisma.fuelRecord.delete).not.toHaveBeenCalled();
    expect(prisma.fuelRecord.deleteMany).not.toHaveBeenCalled();

    const pump = await pumpFuelForContainer("TEMU1536673");
    expect(pump).toMatchObject({ litres: 200, totalCost: 37100, trucks: ["KDV952R"] });

    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    const saved = await recordTrip(clerk, {
      container: "TEMU1536673",
      truck: "KAA111A",
      destination: "Nairobi",
      baseRate: "145000",
      loadingDate: "2026-12-21",
      fuelPaid: "yes",
      fuelLitres: "200",
      fuelPrice: "185.5",
      fuelReceipt: "PUMP",
      driverMileage: "no",
    });
    const fuel = fuelCharge(200, 185.5);
    expect(saved.trip).toMatchObject({
      containerId: "box-1",
      fuelPaid: true,
      fuelLitres: 200,
      fuelPrice: 185.5,
      fuelTotal: fuel,
      netOwed: netOwed({ base: 145000, extra: 0, fuel }),
    });
    expect(prisma.trip.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        containerId: "box-1",
        fuelPaid: true,
        fuelTotal: fuel,
        netOwed: netOwed({ base: 145000, extra: 0, fuel }),
      }),
    }));
  });

  it("excludes deleted trips from monthly and unpaid listings and puts the container back on unrecorded trips", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.officeAlert.findMany).mockResolvedValue([] as never);
    await monthlyTrips("2026-12", { status: "unpaid" });
    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ deletedAt: null }),
    }));

    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([{
      id: "bl-1",
      blNumber: "281186794 30X20HC",
      officeClient: "KAISH",
      officeClientOther: null,
      dischargeDate: new Date("2026-12-20T12:00:00.000Z"),
      consignee: { name: "KAISH" },
      accounting: { containerCount: 1 },
      containers: [{ id: "box-1", number: "TEMU1536673", size: "20FT", dischargeDate: new Date("2026-12-20T12:00:00.000Z") }],
      trips: [],
    }] as never);
    const unrecorded = await listUnrecordedTrips();
    expect(prisma.billOfLading.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({
        trips: expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
      }),
    }));
    expect(unrecorded[0]?.containers[0]).toMatchObject({ number: "TEMU1536673", recorded: false });
  });
});
