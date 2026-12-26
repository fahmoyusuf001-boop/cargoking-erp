import { beforeEach, describe, expect, it, vi } from "vitest";
import { pumpFuelAccounted, pumpFuelBanner, pumpFuelPaymentMessage, pumpFuelSummary } from "../src/lib/fuel-records";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: { findMany: vi.fn(), update: vi.fn() },
    attachment: { findMany: vi.fn() },
    tripPaymentBatch: { create: vi.fn() },
    fuelRecord: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { makePrincipal } from "@/lib/permissions";
import { payTrips } from "@/server/transport-store";
import { pumpFuelForContainer } from "@/server/fuel-store";

const accounts = makePrincipal(["ACCOUNTANT"], { grants: ["transport.pay"], name: "Accounts" });
const payInput = { paidOn: "2026-12-25", mode: "ONLINE", amount: "89350", confirmation: "Paid via M-Pesa" };

const pumpRows = [
  { containerKey: "MSCU1234567", litres: 200, pricePerLitre: 185.5, totalCost: 37100, truckNumber: "KDD281R", fuelingDate: "2026-12-20" },
  { containerKey: "MSCU1234567", litres: 100, pricePerLitre: 185.5, totalCost: 18550, truckNumber: "KDD281R", fuelingDate: "2026-12-22" },
];

function trip(fuel: { fuelPaid: boolean; fuelLitres: number | null; fuelPrice: number | null; fuelTotal: number }) {
  return {
    id: "trip1",
    blId: "bl1",
    containerId: "box1",
    fuelPaid: fuel.fuelPaid,
    fuelLitres: fuel.fuelLitres,
    fuelPrice: fuel.fuelPrice,
    fuelTotal: fuel.fuelTotal,
    baseRate: 145000,
    extraTransport: 0,
    netOwed: 145000 - fuel.fuelTotal,
    payments: [],
    container: { number: "MSCU1234567" },
    truck: { registration: "KDD281R", ownerCompany: "CARGOKING", ownFleet: true },
  };
}

describe("pump fuel summary", () => {
  it("summarises one fueling and several fuelings for the same container", () => {
    const one = pumpFuelSummary([{ litres: 300, pricePerLitre: 185.5, totalCost: 55650, truckNumber: "KDD281R", fuelingDate: "2026-12-20" }]);
    expect(one).toMatchObject({ count: 1, litres: 300, totalCost: 55650, pricePerLitre: 185.5, trucks: ["KDD281R"], dates: ["2026-12-20"] });
    expect(pumpFuelBanner(one!)).toContain("300 L");
    const many = pumpFuelSummary(pumpRows);
    expect(many).toMatchObject({ count: 2, litres: 300, totalCost: 55650, pricePerLitre: 185.5 });
    expect(pumpFuelBanner(many!)).toContain("2 fuelings");
  });

  it("returns the pump fuel summary for a container lookup", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValueOnce([pumpRows[0]] as never);
    await expect(pumpFuelForContainer("mscu 1234567")).resolves.toMatchObject({ count: 1, litres: 200, totalCost: 37100, trucks: ["KDD281R"] });
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValueOnce(pumpRows as never);
    await expect(pumpFuelForContainer("MSCU1234567")).resolves.toMatchObject({ count: 2, litres: 300, totalCost: 55650 });
  });
});

describe("trip payment pump fuel block", () => {
  beforeEach(() => {
    vi.mocked(prisma.trip.findMany).mockReset();
    vi.mocked(prisma.trip.update).mockReset();
    vi.mocked(prisma.attachment.findMany).mockReset();
    vi.mocked(prisma.tripPaymentBatch.create).mockReset();
    vi.mocked(prisma.fuelRecord.findMany).mockReset();
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([{ slotKey: "returneir:box1" }] as never);
    vi.mocked(prisma.trip.update).mockResolvedValue({} as never);
    vi.mocked(prisma.tripPaymentBatch.create).mockResolvedValue({ id: "batch1" } as never);
  });

  it("blocks payment when pump fuel is missing from the trip", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue(pumpRows as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([trip({ fuelPaid: false, fuelLitres: null, fuelPrice: null, fuelTotal: 0 })] as never);
    await expect(payTrips(accounts, ["trip1"], { ...payInput, amount: "145000" })).rejects.toMatchObject({
      status: 400,
      message: pumpFuelPaymentMessage(pumpFuelSummary(pumpRows)!),
    });
    expect(prisma.tripPaymentBatch.create).not.toHaveBeenCalled();
  });

  it("blocks payment when the trip fuel litres are lower than the pump total", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue(pumpRows as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([trip({ fuelPaid: true, fuelLitres: 100, fuelPrice: 185.5, fuelTotal: 18550 })] as never);
    await expect(payTrips(accounts, ["trip1"], { ...payInput, amount: "126450" })).rejects.toMatchObject({ status: 400 });
    expect(prisma.tripPaymentBatch.create).not.toHaveBeenCalled();
  });

  it("allows payment after the trip records the pump fuel", async () => {
    const summary = pumpFuelSummary(pumpRows)!;
    const saved = trip({ fuelPaid: true, fuelLitres: 300, fuelPrice: 185.5, fuelTotal: 55650 });
    expect(pumpFuelAccounted(saved, summary)).toBe(true);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue(pumpRows as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([saved] as never);
    await payTrips(accounts, ["trip1"], payInput);
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
  });

  it("allows payment when the container has no pump fuel", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([trip({ fuelPaid: false, fuelLitres: null, fuelPrice: null, fuelTotal: 0 })] as never);
    await payTrips(accounts, ["trip1"], { ...payInput, amount: "145000" });
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
  });
});
