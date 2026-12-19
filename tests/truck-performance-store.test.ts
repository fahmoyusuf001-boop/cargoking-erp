import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findMany: vi.fn() },
    truck: { findMany: vi.fn(), findUnique: vi.fn() },
    truckDelay: { findMany: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { makePrincipal } from "@/lib/permissions";
import { openTripsForPlate, saveTruckDelay, truckPerformance } from "@/server/truck-performance-store";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { name: "Clerk" });

describe("truck performance store", () => {
  beforeEach(() => {
    vi.mocked(prisma.trip.findMany).mockReset();
    vi.mocked(prisma.truck.findMany).mockReset();
    vi.mocked(prisma.truck.findUnique).mockReset();
    vi.mocked(prisma.truckDelay.findMany).mockReset();
    vi.mocked(prisma.truckDelay.create).mockReset();
  });

  it("finds an open trip from a previous month by truck plate", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{
      id: "trip-old",
      loadingDate: new Date("2026-11-28T00:00:00.000Z"),
      destinationName: "Nairobi",
      truck: { registration: "KDV123A", transporterName: "Nexus", ownerCompany: "NEXUS" },
      container: { number: "MSKU1234567" },
      bl: { blNumber: "BL9", officeClient: "KAISH", officeClientOther: null },
    }] as never);
    const rows = await openTripsForPlate("kdv 123");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("trip-old");
    expect(rows[0].plate).toBe("KDV123A");
  });

  it("saves a mechanical delay and a client-charge delay on the truck history", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "t1", registration: "KAA1", ownerCompany: "CARGOKING", ownFleet: true } as never);
    vi.mocked(prisma.truckDelay.create).mockResolvedValue({ id: "d1" } as never);
    await saveTruckDelay(clerk, { truckId: "t1", tripId: "trip1", kind: "OPEN_TRIP", reasonType: "MECHANICAL", mechanicalDuration: "6 hours", daysElapsed: "4" });
    await saveTruckDelay(clerk, { truckId: "t1", tripId: "trip1", kind: "OPEN_TRIP", reasonType: "CLIENT_OFFLOAD", clientCharged: "yes", clientChargeAmount: "2500", daysElapsed: "4" });
    expect(prisma.truckDelay.create).toHaveBeenNthCalledWith(1, expect.objectContaining({
      data: expect.objectContaining({ reasonType: "MECHANICAL", mechanicalDuration: "6 hours" }),
    }));
    expect(prisma.truckDelay.create).toHaveBeenNthCalledWith(2, expect.objectContaining({
      data: expect.objectContaining({ reasonType: "CLIENT_OFFLOAD", clientCharged: true, clientChargeAmount: 2500 }),
    }));
  });

  it("rolls up only Cargoking and Nexus trucks", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([
      { id: "ck", registration: "KAA1", ownerCompany: "CARGOKING", ownFleet: true, transporterName: "Cargoking Express Ltd", ownerName: null, ownerOther: null, status: "AVAILABLE" },
      { id: "nx", registration: "KBB2", ownerCompany: "NEXUS", ownFleet: false, transporterName: "Nexus", ownerName: null, ownerOther: null, status: "AVAILABLE" },
      { id: "ot", registration: "KCC3", ownerCompany: "OTHER", ownFleet: false, transporterName: "Salim", ownerName: null, ownerOther: null, status: "AVAILABLE" },
    ] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([
      { id: "1", truckId: "ck", loadingDate: new Date("2026-12-15T00:00:00.000Z"), recordedAt: new Date("2026-12-15T00:00:00.000Z"), closedAt: null, open: true, container: { number: "MSKU1" }, bl: { officeClient: "KAISH", officeClientOther: null } },
      { id: "2", truckId: "ot", loadingDate: new Date("2026-12-15T00:00:00.000Z"), recordedAt: new Date("2026-12-10T00:00:00.000Z"), closedAt: null, open: true, container: { number: "MSKU9" }, bl: { officeClient: "KAISH", officeClientOther: null } },
    ] as never);
    vi.mocked(prisma.truckDelay.findMany).mockResolvedValue([] as never);
    const report = await truckPerformance({ today: "2026-12-19", month: "2026-12", week: "2026-12-19" });
    expect(report.weekly.flatMap((group) => group.trucks.map((truck) => truck.plate))).toEqual(["KAA1", "KBB2"]);
    expect(report.monthly.find((group) => group.company === "CARGOKING")?.trucks[0].containers).toEqual(["MSKU1"]);
    expect(report.worst.find((group) => group.company === "NEXUS")?.trucks[0]).toEqual({ id: "nx", plate: "KBB2", trips: 0 });
    expect(report.delayed.map((row) => row.plate)).toEqual(["KAA1"]);
    expect(report.delayed[0].kind).toBe("OPEN_TRIP");
  });
});
