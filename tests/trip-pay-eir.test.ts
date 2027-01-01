import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    attachment: { findMany: vi.fn() },
    tripRate: { findFirst: vi.fn() },
    tripPaymentBatch: { create: vi.fn() },
    container: { findMany: vi.fn() },
    truck: { findFirst: vi.fn(), findUnique: vi.fn() },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
    billOfLading: { findMany: vi.fn() },
    fieldLoading: { findMany: vi.fn() },
    officeAlert: { findMany: vi.fn() },
    fuelRecord: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { makePrincipal } from "@/lib/permissions";
import { EMPTY_NOT_RETURNED } from "@/lib/transport";
import { closeTrip, monthlyTrips, payTrips, recordTrip, updateTripAmounts } from "@/server/transport-store";

const accounts = makePrincipal(["ACCOUNTANT"], { grants: ["transport.pay"], name: "Accounts" });
const admin = makePrincipal(["OWNER"], { grants: ["transport.pay"], name: "Admin" });
const superAdmin = makePrincipal(["SUPER_ADMIN"], { name: "Super Admin" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { name: "Clerk" });

const unpaidTrip = {
  id: "trip1",
  blId: "bl1",
  containerId: "box1",
  destinationName: "Nairobi",
  baseRate: 145000,
  extraTransport: 0,
  fuelTotal: 0,
  netOwed: 145000,
  payments: [],
  container: { number: "MSKU1234567" },
  truck: { registration: "KAA1", ownerCompany: "OTHER", ownFleet: false },
};

const payInput = { paidOn: "2026-12-19", mode: "ONLINE", amount: "145000", confirmation: "Paid via M-Pesa" };

describe("trip payment EIR block and amount edits", () => {
  beforeEach(() => {
    vi.mocked(prisma.trip.findMany).mockReset();
    vi.mocked(prisma.trip.findUnique).mockReset();
    vi.mocked(prisma.trip.update).mockReset();
    vi.mocked(prisma.attachment.findMany).mockReset();
    vi.mocked(prisma.tripRate.findFirst).mockReset();
    vi.mocked(prisma.tripPaymentBatch.create).mockReset();
    vi.mocked(prisma.trip.findMany).mockResolvedValue([unpaidTrip] as never);
    vi.mocked(prisma.trip.findUnique).mockResolvedValue(unpaidTrip as never);
    vi.mocked(prisma.trip.update).mockResolvedValue(unpaidTrip as never);
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 145000 } as never);
    vi.mocked(prisma.tripPaymentBatch.create).mockResolvedValue({ id: "batch1" } as never);
    vi.mocked(prisma.trip.create).mockReset();
    vi.mocked(prisma.container.findMany).mockReset();
    vi.mocked(prisma.truck.findFirst).mockReset();
    vi.mocked(prisma.billOfLading.findMany).mockReset();
    vi.mocked(prisma.fieldLoading.findMany).mockReset();
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fieldLoading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.officeAlert.findMany).mockReset();
    vi.mocked(prisma.officeAlert.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
  });

  it("blocks Accounts, Admin and Super Admin from paying a container trip without an EIR", async () => {
    for (const actor of [accounts, admin, superAdmin]) {
      await expect(payTrips(actor, ["trip1"], payInput)).rejects.toThrow(EMPTY_NOT_RETURNED);
    }
    expect(prisma.tripPaymentBatch.create).not.toHaveBeenCalled();
  });

  it("lets Accounts pay once Empty Return has attached the EIR", async () => {
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([{ slotKey: "returneir:box1" }] as never);
    await payTrips(accounts, ["trip1"], payInput);
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
  });

  it("closes a container trip without an EIR so the truck can load another container", async () => {
    await closeTrip(clerk, "trip1");
    expect(prisma.attachment.findMany).not.toHaveBeenCalled();
    expect(prisma.trip.update).toHaveBeenCalledWith({ where: { id: "trip1" }, data: { open: false, status: "DELIVERED", closedAt: expect.any(Date) } });
    vi.mocked(prisma.container.findMany).mockResolvedValue([{
      id: "box2",
      blId: "bl2",
      number: "MSKU7654321",
      size: "40FT",
      bl: { blNumber: "BL2", consignee: { name: "KAISH" }, officeClient: "KAISH", officeClientOther: null, containers: [{ id: "box2" }], trips: [] },
    }] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue({ id: "truck1", registration: "KAA1", ownerCompany: "OTHER", ownFleet: false, driverId: null, trips: [] } as never);
    vi.mocked(prisma.trip.create).mockResolvedValue({ id: "trip2" } as never);
    await recordTrip(clerk, { loadingDate: "2026-12-19", container: "MSKU7654321", truck: "KAA1", destination: "Nairobi", baseRate: "145000", driverMileage: "no" });
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValueOnce([{ litres: 300, pricePerLitre: 185.5, totalCost: 55650, truckNumber: "KAA1", fuelingDate: "2026-12-20" }] as never);
    await expect(recordTrip(clerk, { loadingDate: "2026-12-19", container: "MSKU7654321", truck: "KAA1", destination: "Nairobi", baseRate: "145000", fuelPaid: "no", driverMileage: "no" })).rejects.toMatchObject({ status: 400 });
    expect(prisma.truck.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      include: { trips: { where: { open: true, deletedAt: null }, select: { id: true } } },
    }));
    expect(prisma.trip.create).toHaveBeenCalled();
  });

  it("records an outside-Nairobi trip from the current rate with no extra transport", async () => {
    vi.mocked(prisma.container.findMany).mockResolvedValue([{
      id: "box3",
      blId: "bl3",
      number: "MSKU7654321",
      size: "40FT",
      bl: { blNumber: "BL3", consignee: { name: "KAISH" }, officeClient: "KAISH", officeClientOther: null, containers: [{ id: "box3" }], trips: [] },
    }] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue({ id: "truck1", registration: "KAA1", ownerCompany: "OTHER", ownFleet: false, driverId: null, trips: [] } as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 220000 } as never);
    vi.mocked(prisma.trip.create).mockResolvedValue({ id: "trip3" } as never);
    await recordTrip(clerk, { loadingDate: "2026-12-19", container: "MSKU7654321", truck: "KAA1", destination: "Meru", baseRate: "220000", extraTransport: "9000", driverMileage: "no" });
    expect(prisma.trip.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        destinationName: "Meru",
        baseRate: 220000,
        extraTransport: 0,
        transporterExtra: 0,
        extraConfirmed: true,
        netOwed: 220000,
      }),
    });
  });

  it("keeps a closed unpaid trip on Monthly trips and still blocks payment until the EIR is attached", async () => {
    const closed = {
      ...unpaidTrip,
      open: false,
      loadingDate: new Date("2026-12-10T00:00:00.000Z"),
      paymentDue: new Date("2026-12-24T00:00:00.000Z"),
      baseRateOverridden: false,
      transporterExtra: 0,
      fuelPending: null,
      blId: "bl1",
      bl: { blNumber: "BL1", officeClient: "KAISH", officeClientOther: null, consignee: { name: "KAISH" } },
      container: { number: "MSKU1234567" },
      truck: { registration: "KAA1", trailerPlate: null, transporterName: "Nexus", ownerCompany: "OTHER", ownFleet: false },
      driver: null,
      payments: [],
    };
    vi.mocked(prisma.trip.findMany).mockResolvedValue([closed] as never);
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([] as never);
    const report = await monthlyTrips("2026-12", { status: "unpaid" });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].paid).toBe(false);
    expect(report.rows[0].open).toBe(false);
    expect(report.rows[0].emptyReturn).toBe("Not returned / No EIR");
    for (const actor of [accounts, admin, superAdmin]) {
      await expect(payTrips(actor, ["trip1"], payInput)).rejects.toThrow(EMPTY_NOT_RETURNED);
    }
    expect(prisma.tripPaymentBatch.create).not.toHaveBeenCalled();
  });

  it("lets Accounts pay a closed trip once Empty Return has attached the EIR", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{ ...unpaidTrip, open: false }] as never);
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([{ slotKey: "returneir:box1" }] as never);
    await payTrips(accounts, ["trip1"], payInput);
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
  });

  it("does not require an EIR for a trip with no container", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{ ...unpaidTrip, containerId: null, container: null }] as never);
    await payTrips(accounts, ["trip1"], payInput);
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
    expect(prisma.attachment.findMany).not.toHaveBeenCalled();
  });

  it("recalculates net owed when Base, Extra and Fuel are corrected before payment", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, open: false, destinationName: "Nakuru", extraTransport: 0, fuelTotal: 0 } as never);
    await updateTripAmounts(clerk, "trip1", { base: "150000", extra: "8000", fuel: "5000" });
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ baseRate: 150000, extraTransport: 8000, fuelTotal: 5000, netOwed: 153000 }),
    }));
  });

  it("refuses to edit amounts on a paid trip", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, payments: [{ amount: 145000 }] } as never);
    await expect(updateTripAmounts(clerk, "trip1", { base: "150000", extra: "0", fuel: "0" })).rejects.toThrow("A paid trip cannot be edited");
  });
});
