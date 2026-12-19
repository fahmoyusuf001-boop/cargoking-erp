import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    attachment: { findMany: vi.fn() },
    tripRate: { findFirst: vi.fn() },
    tripPaymentBatch: { create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { makePrincipal } from "@/lib/permissions";
import { EMPTY_NOT_RETURNED } from "@/lib/transport";
import { closeTrip, payTrips, updateTripAmounts } from "@/server/transport-store";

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

  it("blocks closing a container trip until the EIR is attached, including for Admin", async () => {
    await expect(closeTrip(admin, "trip1")).rejects.toThrow(EMPTY_NOT_RETURNED);
    expect(prisma.trip.update).not.toHaveBeenCalled();
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([{ slotKey: "returneir:box1" }] as never);
    await closeTrip(admin, "trip1");
    expect(prisma.trip.update).toHaveBeenCalledWith({ where: { id: "trip1" }, data: { open: false, status: "DELIVERED" } });
  });

  it("does not require an EIR for a trip with no container", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{ ...unpaidTrip, containerId: null, container: null }] as never);
    await payTrips(accounts, ["trip1"], payInput);
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
    expect(prisma.attachment.findMany).not.toHaveBeenCalled();
  });

  it("recalculates net owed when Base, Extra and Fuel are corrected before payment", async () => {
    vi.mocked(prisma.trip.findUnique).mockResolvedValue({ ...unpaidTrip, destinationName: "Nakuru", extraTransport: 0, fuelTotal: 0 } as never);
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
