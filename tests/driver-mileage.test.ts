import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  DEFAULT_DRIVER_MILEAGE_LOCKS,
  parseEditedDriverMileage,
  parseRecordedDriverMileage,
  truckMileageLocked,
} from "../src/lib/driver-mileage";
import { netOwed } from "../src/lib/transport";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    attachment: { findMany: vi.fn() },
    tripRate: { findFirst: vi.fn() },
    container: { findMany: vi.fn() },
    truck: { findFirst: vi.fn(), findUnique: vi.fn() },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
    billOfLading: { findMany: vi.fn() },
    fieldLoading: { findMany: vi.fn() },
    officeAlert: { findMany: vi.fn() },
    fuelRecord: { findMany: vi.fn() },
    driverMileageLock: { findMany: vi.fn() },
    driver: { create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ warningForTrip: vi.fn(async () => "") }));

import { prisma } from "@/lib/prisma";
import { recordTrip, updateTripAmounts } from "../src/server/transport-store";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { name: "Clerk" });
const admin = makePrincipal(["OWNER"], { name: "Admin" });
const locks = DEFAULT_DRIVER_MILEAGE_LOCKS;

describe("driver mileage rules", () => {
  it("locks the six owners and their live spellings, and leaves BULLE/CKING unlocked", () => {
    expect(truckMileageLocked({ ownerCompany: "CARGOKING", truckCompany: "CARGOKING EXPRESS LTD" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "CARGOKING", ownerName: "YUSUF ABDULLAHI NEXUS" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "NEXUS", ownerName: "YUSUF ABDULLAHI NEXUS", truckCompany: "Nexus" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "ANZAL(CKING)", truckCompany: "ANZAL(CKING)" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "MERYAM/CKING" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "SULEIMAN ABDI" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "Adan reys" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "ADAN REYS" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "YUSUF ABDULLAHI NEXUS", truckCompany: "ANZAL(CKING)" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "ANZAL" }, locks)).toBe(true);
    expect(truckMileageLocked({ ownerCompany: "OTHER", ownerName: "BULLE/CKING", truckCompany: "BULLE/CKING" }, locks)).toBe(false);
  });

  it("requires a deliberate amount when Yes, and stores nothing when No", () => {
    expect(parseRecordedDriverMileage({ driverMileage: "yes", driverMileageAmount: "" }, { locked: false })).toMatchObject({ error: expect.stringMatching(/Pick a Driver Mileage amount/) });
    expect(parseRecordedDriverMileage({ driverMileage: "yes", driverMileageAmount: "12000" }, { locked: false })).toMatchObject({ error: expect.stringMatching(/must be/) });
    expect(parseRecordedDriverMileage({ driverMileage: "yes", driverMileageAmount: "15000" }, { locked: false })).toEqual({ yes: true, amount: 15000 });
    expect(parseRecordedDriverMileage({ driverMileage: "no", driverMileageAmount: "15000" }, { locked: false })).toEqual({ yes: false, amount: 0 });
    expect(parseRecordedDriverMileage({ driverMileage: "no" }, { locked: true })).toMatchObject({ error: expect.stringMatching(/locked/) });
  });

  it("lets an admin set No on a locked owner after recording, and leaves a legacy No untouched when mileage is omitted", () => {
    expect(parseEditedDriverMileage({}, { yes: false, amount: 0 }, { locked: true, admin: false })).toEqual({ yes: false, amount: 0 });
    expect(parseEditedDriverMileage({ driverMileage: "no" }, { yes: true, amount: 15000 }, { locked: true, admin: false })).toMatchObject({ error: expect.stringMatching(/locked/) });
    expect(parseEditedDriverMileage({ driverMileage: "no" }, { yes: true, amount: 15000 }, { locked: true, admin: true })).toEqual({ yes: false, amount: 0 });
    expect(parseEditedDriverMileage({ driverMileage: "yes", driverMileageAmount: "20000" }, { yes: false, amount: 0 }, { locked: true, admin: true })).toEqual({ yes: true, amount: 20000 });
  });

  it("deducts mileage like fuel and never lets net owed go negative", () => {
    expect(netOwed({ base: 145000, extra: 0, fuel: 10000, mileage: 15000 })).toBe(120000);
    expect(netOwed({ base: 20000, extra: 0, fuel: 10000, mileage: 15000 })).toBe(0);
  });
});

describe("driver mileage recording and edits", () => {
  beforeEach(() => {
    vi.mocked(prisma.container.findMany).mockResolvedValue([{
      id: "box1",
      blId: "bl1",
      number: "MSKU7654321",
      size: "40FT",
      bl: { blNumber: "BL1", consignee: { name: "KAISH" }, officeClient: "KAISH", officeClientOther: null, containers: [{ id: "box1" }], trips: [] },
    }] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue({ id: "truck1", registration: "KAA1", ownerCompany: "OTHER", ownerName: "BULLE CKING", truckCompany: "BULLE CKING", ownFleet: false, driverId: null, trips: [] } as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 145000 } as never);
    vi.mocked(prisma.trip.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "trip-new", ...data }) as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fieldLoading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.officeAlert.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.driverMileageLock.findMany).mockResolvedValue(locks as never);
    vi.mocked(prisma.trip.update).mockResolvedValue({} as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 145000 } as never);
  });

  it("rejects a new trip with Yes and no amount, and deducts a chosen amount", async () => {
    await expect(recordTrip(clerk, {
      loadingDate: "2026-12-19",
      container: "MSKU7654321",
      truck: "KAA1",
      destination: "Nairobi",
      baseRate: "145000",
      driverMileage: "yes",
    })).rejects.toMatchObject({ status: 400 });

    await recordTrip(clerk, {
      loadingDate: "2026-12-19",
      container: "MSKU7654321",
      truck: "KAA1",
      destination: "Nairobi",
      baseRate: "145000",
      driverMileage: "yes",
      driverMileageAmount: "15000",
    });
    expect(prisma.trip.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ driverMileage: true, driverMileageAmount: 15000, netOwed: 130000 }),
    }));
  });

  it("blocks No for a locked owner on Record trip", async () => {
    vi.mocked(prisma.truck.findFirst).mockResolvedValue({ id: "truck-ck", registration: "KAA1", ownerCompany: "CARGOKING", ownerName: "CARGOKING EXPRESS LTD", truckCompany: "CARGOKING EXPRESS LTD", ownFleet: true, driverId: null, trips: [] } as never);
    await expect(recordTrip(clerk, {
      loadingDate: "2026-12-19",
      container: "MSKU7654321",
      truck: "KAA1",
      destination: "Nairobi",
      baseRate: "145000",
      driverMileage: "no",
    })).rejects.toMatchObject({ status: 400 });
  });

  it("does not change a legacy trip when other amounts are edited, and lets an admin add mileage later", async () => {
    const legacy = {
      id: "trip1",
      blId: "bl1",
      destinationName: "Nairobi",
      baseRate: 145000,
      extraTransport: 0,
      fuelTotal: 0,
      driverMileage: false,
      driverMileageAmount: 0,
      netOwed: 145000,
      payments: [],
      deletedAt: null,
      container: { number: "MSKU1234567" },
      truck: { registration: "KAA1", ownerCompany: "CARGOKING", ownerName: "CARGOKING EXPRESS LTD", truckCompany: "CARGOKING EXPRESS LTD", ownFleet: true },
    };
    vi.mocked(prisma.trip.findUnique).mockResolvedValue(legacy as never);
    await updateTripAmounts(clerk, "trip1", { base: "145000", extra: "0", fuel: "0" });
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ driverMileage: false, driverMileageAmount: 0, netOwed: 145000 }),
    }));

    await updateTripAmounts(admin, "trip1", { base: "145000", extra: "0", fuel: "0", driverMileage: "yes", driverMileageAmount: "10000" });
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ driverMileage: true, driverMileageAmount: 10000, netOwed: 135000 }),
    }));
  });
});
