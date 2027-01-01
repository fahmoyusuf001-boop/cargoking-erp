import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal, canChangeTripTruck, canDecideTripTruckChange, canRequestTripTruckChange } from "../src/lib/permissions";
import {
  DUPLICATE_PENDING,
  FUEL_CONFIRM_REQUIRED,
  PAID_TRIP_TRUCK_BLOCK,
  fieldLoadingMismatch,
  fuelIsLinked,
  fuelRecordsForTrip,
  reasonIssue,
  tripHasPayment,
} from "../src/lib/trip-truck-change";

const admin = makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" });
const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "super-1", name: "Super Admin" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk-1", name: "Clerk" });
const updates = makePrincipal(["UPDATES"], { id: "updates-1", name: "Updates" });
const viewer = makePrincipal(["READ_ONLY"], { id: "view-1", name: "Viewer" });

describe("trip truck change permissions", () => {
  it("lets Admin, Super Admin and Owner change a truck directly", () => {
    expect(canChangeTripTruck(admin)).toBe(true);
    expect(canChangeTripTruck(superAdmin)).toBe(true);
    expect(canDecideTripTruckChange(admin)).toBe(true);
    expect(canRequestTripTruckChange(admin)).toBe(false);
  });

  it("lets Transport staff request a change and blocks everyone else", () => {
    expect(canRequestTripTruckChange(clerk)).toBe(true);
    expect(canChangeTripTruck(clerk)).toBe(false);
    expect(canRequestTripTruckChange(updates)).toBe(false);
    expect(canChangeTripTruck(viewer)).toBe(false);
    expect(canRequestTripTruckChange(viewer)).toBe(false);
  });
});

describe("trip truck change rules", () => {
  it("blocks any trip that already has a payment and requires a reason", () => {
    expect(tripHasPayment([{ amount: 100 }])).toBe(true);
    expect(tripHasPayment([])).toBe(false);
    expect(reasonIssue("")).toMatch(/reason/i);
    expect(reasonIssue("Wrong truck recorded")).toBeNull();
    expect(PAID_TRIP_TRUCK_BLOCK).toMatch(/paid trip/i);
  });

  it("treats fuel total, pending fuel and matching fuel records as linked fuel", () => {
    expect(fuelIsLinked({ fuelTotal: 1200 })).toBe(true);
    expect(fuelIsLinked({ fuelPending: { litres: 40 } })).toBe(true);
    expect(fuelIsLinked({ records: [{ id: "f1" }] })).toBe(true);
    expect(fuelIsLinked({ fuelTotal: 0, records: [] })).toBe(false);
    expect(FUEL_CONFIRM_REQUIRED).toMatch(/fuel/i);
  });

  it("matches fuel records to the trip container and flags a Field Loading mismatch", () => {
    const matched = fuelRecordsForTrip([
      { id: "f1", containerKey: "PCIU1554054", containerNumber: "PCIU1554054", blNumber: "BL1", truckNumber: "KCZ510X", truckOwner: "Old Owner", litres: 80 },
      { id: "f2", containerKey: "OTHER1234567", containerNumber: "OTHER1234567", blNumber: "BL2", truckNumber: "KAA111A", truckOwner: "Other", litres: 10 },
    ], { containerNumber: "PCIU 1554054", blNumber: "BL1", cargoType: "CONTAINERIZED" });
    expect(matched.map((row) => row.id)).toEqual(["f1"]);
    expect(fieldLoadingMismatch("KCZ510X", { plate: "KDA123A", owner: "Jane Wanjiku" })).toBe(true);
    expect(fieldLoadingMismatch("KDA 123A", { plate: "KDA123A", owner: "Jane Wanjiku" })).toBe(false);
    expect(fieldLoadingMismatch("KCZ510X", null)).toBe(false);
  });
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    truck: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
    driver: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    fuelRecord: { findMany: vi.fn(), updateMany: vi.fn() },
    fieldLoading: { findMany: vi.fn() },
    tripTruckChange: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    fuelCompany: { upsert: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/transport-store", () => ({
  registerTruck: vi.fn(),
}));
vi.mock("@/server/field-check", () => ({ clearRegisteredTruckAlerts: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { registerTruck } from "@/server/transport-store";
import {
  changeTripTruck,
  decideTripTruckChange,
  previewTripTruckChange,
  requestTripTruckChange,
} from "../src/server/trip-truck-change";

const currentTruck = {
  id: "truck-old",
  registration: "KCZ510X",
  ownerName: "Old Owner Co",
  transporterName: "Old Owner Co",
  truckCompany: "Old Owner Co",
  ownerCompany: "OTHER",
  ownerOther: "Old Owner Co",
  driverId: "drv-old",
  status: "AVAILABLE",
};
const nextTruck = {
  id: "truck-new",
  registration: "KDA123A",
  ownerName: "Jane Wanjiku",
  transporterName: "Jane Wanjiku",
  truckCompany: "Jane Wanjiku",
  ownerCompany: "OTHER",
  ownerOther: "Jane Wanjiku",
  driverId: "drv-new",
  driver: { id: "drv-new", name: "Peter Driver" },
  status: "AVAILABLE",
};
const unpaidTrip = {
  id: "trip-1",
  blId: "bl-1",
  truckId: "truck-old",
  driverId: "drv-old",
  cargoType: "CONTAINERIZED",
  fuelTotal: 0,
  fuelPending: null,
  outsideTransporter: null,
  payments: [],
  truck: currentTruck,
  driver: { id: "drv-old", name: "Old Driver" },
  container: { number: "PCIU1554054" },
  bl: { id: "bl-1", blNumber: "HUA606920000" },
};

function mockHappyPath() {
  vi.mocked(prisma.trip.findUnique).mockResolvedValue(unpaidTrip as never);
  vi.mocked(prisma.trip.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.trip.update).mockResolvedValue({ ...unpaidTrip, truckId: nextTruck.id } as never);
  vi.mocked(prisma.truck.findUnique).mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (where.id === nextTruck.id) return nextTruck as never;
    if (where.id === currentTruck.id) return { ...currentTruck, driver: unpaidTrip.driver } as never;
    return null;
  });
  vi.mocked(prisma.truck.findMany).mockResolvedValue([{ ...currentTruck, trips: [] }, { ...nextTruck, trips: [] }] as never);
  vi.mocked(prisma.driver.findUnique).mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (where.id === "drv-new") return { id: "drv-new", name: "Peter Driver" } as never;
    if (where.id === "drv-old") return { id: "drv-old", name: "Old Driver" } as never;
    return null;
  });
  vi.mocked(prisma.driver.findMany).mockResolvedValue([{ id: "drv-new", name: "Peter Driver" }] as never);
  vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.fuelRecord.updateMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(prisma.fieldLoading.findMany).mockResolvedValue([
    { confirmedAt: new Date(), trucks: "", transportCompany: "", lines: [{ containerNumber: "PCIU1554054", plate: "KDA123A", ownerName: "Jane Wanjiku" }] },
  ] as never);
  vi.mocked(prisma.tripTruckChange.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.tripTruckChange.updateMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.tripTruckChange.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "req-1", ...data }) as never);
  vi.mocked(prisma.tripTruckChange.update).mockResolvedValue({ id: "req-1", status: "APPROVED" } as never);
  vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
    if (typeof fn === "function") return (fn as (tx: typeof prisma) => unknown)(prisma);
    return fn;
  });
}

describe("trip truck change store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHappyPath();
  });

  it("shows Field Loading truck and owner beside the current trip truck", async () => {
    const preview = await previewTripTruckChange(admin, "trip-1");
    expect(preview.current.plate).toBe("KCZ510X");
    expect(preview.current.owner).toMatch(/Old Owner/);
    expect(preview.fieldLoading).toEqual({ plate: "KDA123A", owner: "Jane Wanjiku" });
    expect(preview.fieldMismatch).toBe(true);
  });

  it("lets Admin change an unpaid trip, clears the old driver by using the new truck driver, and writes audit", async () => {
    const result = await changeTripTruck(admin, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck allocated", driverMode: "new-truck" });
    expect(result.after.plate).toBe("KDA123A");
    expect(result.after.driverName).toBe("Peter Driver");
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { truckId: "truck-new", driverId: "drv-new" },
    }));
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      entity: "Trip",
      summary: expect.stringContaining("KCZ510X"),
      before: expect.objectContaining({ plate: "KCZ510X", owner: expect.stringMatching(/Old Owner/) }),
      after: expect.objectContaining({ plate: "KDA123A", reason: "Wrong truck allocated" }),
    }));
  });

  it("blocks staff from changing a truck directly and blocks users without transport edit", async () => {
    await expect(changeTripTruck(clerk, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toMatchObject({ status: 403 });
    await expect(requestTripTruckChange(updates, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toMatchObject({ status: 403 });
    await expect(changeTripTruck(viewer, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toMatchObject({ status: 403 });
  });

  it("lets Transport staff request a change and stops a second pending request", async () => {
    const saved = await requestTripTruckChange(clerk, { tripId: "trip-1", truckId: "truck-new", reason: "Field loading used KDA123A" });
    expect(saved.id).toBe("req-1");
    expect(prisma.tripTruckChange.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tripId: "trip-1", proposedPlate: "KDA123A", requestedById: "clerk-1" }),
    }));
    vi.mocked(prisma.tripTruckChange.findFirst).mockResolvedValue({ id: "req-1" } as never);
    await expect(requestTripTruckChange(clerk, { tripId: "trip-1", truckId: "truck-new", reason: "Again" })).rejects.toThrow(DUPLICATE_PENDING);
  });

  it("hard-blocks a paid trip for Admin change, staff request and approval", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, payments: [{ id: "pay-1", amount: 145000 }] } as never);
    await expect(changeTripTruck(admin, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toThrow(PAID_TRIP_TRUCK_BLOCK);
    await expect(requestTripTruckChange(clerk, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toThrow(PAID_TRIP_TRUCK_BLOCK);
    vi.mocked(prisma.tripTruckChange.findUnique).mockResolvedValue({
      id: "req-1",
      tripId: "trip-1",
      status: "PENDING",
      proposedTruckId: "truck-new",
      proposedPlate: "KDA123A",
      proposedOwner: "Jane Wanjiku",
      proposedCompany: "Jane Wanjiku",
      proposedPhone: "0700000000",
      proposedDriverId: "drv-new",
      reason: "Wrong truck",
      updateFuel: false,
      currentPlate: "KCZ510X",
    } as never);
    await expect(decideTripTruckChange(admin, { requestId: "req-1", decision: "APPROVE", confirmFuel: "yes" })).rejects.toThrow(PAID_TRIP_TRUCK_BLOCK);
  });

  it("requires fuel confirmation and can update linked fuel records", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, fuelTotal: 14800 } as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([
      { id: "fuel-1", containerKey: "PCIU1554054", containerNumber: "PCIU1554054", blNumber: "HUA606920000", truckNumber: "KCZ510X", truckOwner: "Old Owner Co", litres: 80 },
    ] as never);
    await expect(changeTripTruck(admin, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck" })).rejects.toThrow(FUEL_CONFIRM_REQUIRED);
    await changeTripTruck(admin, { tripId: "trip-1", truckId: "truck-new", reason: "Wrong truck", confirmFuel: "yes", updateFuel: "yes", driverMode: "clear" });
    expect(prisma.fuelRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ truckId: "truck-new", truckNumber: "KDA123A", truckOwner: "Jane Wanjiku" }),
    }));
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({ data: { truckId: "truck-new", driverId: null } }));
  });

  it("approves a pending request with the same reassignment rules and can reject with a note", async () => {
    vi.mocked(prisma.tripTruckChange.findUnique).mockResolvedValue({
      id: "req-1",
      tripId: "trip-1",
      status: "PENDING",
      proposedTruckId: "truck-new",
      proposedPlate: "KDA123A",
      proposedOwner: "Jane Wanjiku",
      proposedCompany: "Jane Wanjiku",
      proposedPhone: "0700000000",
      proposedDriverId: null,
      reason: "Field loading mismatch",
      updateFuel: false,
      currentPlate: "KCZ510X",
    } as never);
    await decideTripTruckChange(admin, { requestId: "req-1", decision: "APPROVE" });
    expect(prisma.trip.update).toHaveBeenCalled();
    expect(prisma.tripTruckChange.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "APPROVED" }),
    }));

    vi.mocked(prisma.trip.update).mockClear();
    await decideTripTruckChange(admin, { requestId: "req-1", decision: "REJECT", decisionNote: "Keep current truck" });
    expect(prisma.trip.update).not.toHaveBeenCalled();
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      entity: "TripTruckChange",
      summary: expect.stringContaining("Rejected"),
    }));
  });

  it("registers a new truck on Admin change when the plate is not on the fleet", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([currentTruck] as never);
    vi.mocked(registerTruck).mockResolvedValue({ id: "truck-created" } as never);
    vi.mocked(prisma.truck.findUnique).mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "truck-created") {
        return { ...nextTruck, id: "truck-created", registration: "KBB999Z", driverId: null, driver: null } as never;
      }
      return null;
    });
    await changeTripTruck(admin, {
      tripId: "trip-1",
      plate: "KBB999Z",
      ownerName: "Mary Njeri",
      truckCompany: "Mary Njeri",
      ownerPhone: "0712345678",
      reason: "Unregistered field truck",
      driverMode: "clear",
    });
    expect(registerTruck).toHaveBeenCalled();
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { truckId: "truck-created", driverId: null },
    }));
  });
});
