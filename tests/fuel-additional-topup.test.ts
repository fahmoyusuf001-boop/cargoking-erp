import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { CONTAINER_ALREADY_FUELED, EPRA_PRICE_EXPIRED } from "../src/lib/fuel-records";
import { fuelSlipFromRecord } from "../src/lib/fuel-slip";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn() },
    truck: { findUnique: vi.fn() },
    container: { findMany: vi.fn(async () => []) },
    billOfLading: { findMany: vi.fn(async () => []) },
    fuelRecord: { create: vi.fn(), findMany: vi.fn(async () => []), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    fuelCompanyDiscount: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    trip: { findMany: vi.fn(async () => []), update: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { confirmPendingFuel, createFuelRecord } from "../src/server/fuel-store";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const now = new Date("2026-12-26T10:00:00+03:00");
const pending = {
  id: "fuel-pending",
  containerPending: true,
  truckId: "truck-ck",
  truckNumber: "KDD281R",
  truckOwner: "Amina Yusuf",
  truckCompany: "Cargoking Express Limited",
  fuelingDate: "2026-12-26",
  litres: 50,
  pricePerLitre: 185.5,
  basePumpPricePerLitre: 185.5,
  discountPerLitre: 0,
  totalCost: 9275,
  givenBy: "Pump One",
  approvedBy: "AYG",
  createdByName: "Pump One",
};

describe("pending container additional fuel", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 185.5,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "truck-ck", registration: "KDD281R", ownerName: "Amina Yusuf", truckCompany: "Cargoking Express Limited", ownerCompany: "CARGOKING", status: "AVAILABLE" } as never);
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue(pending as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.update).mockReset();
    vi.mocked(prisma.fuelRecord.update).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...pending, ...data }) as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU1000001", bl: { blNumber: "DEMOBL-WAIT", consignee: { name: "DEMO Northline Commodities" } } }] as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => vi.mocked(prisma.billOfLading.findMany)() as never,
    ) as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.trip.update).mockReset();
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-next", createdByName: "Pump One", ...data }) as never);
  });

  it("adds 300 L at confirmation, syncs 350 L to Transport, and locks the container", async () => {
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{
      id: "trip-1",
      fuelPaid: true,
      baseRate: 145000,
      extraTransport: 0,
      payments: [],
      container: { number: "DMOU1000001" },
    }] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockImplementation(async (args?: { where?: { cargoType?: string; containerPending?: boolean } }) => {
      if (args?.where?.cargoType === "CONTAINERIZED" && args.where.containerPending === false) {
        return [{
          containerKey: "DMOU1000001",
          litres: 350,
          pricePerLitre: 185.5,
          totalCost: 64925,
          truckNumber: "KDD281R",
          fuelingDate: "2026-12-26",
        }] as never;
      }
      return [] as never;
    });
    const confirmed = await confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "DMOU1000001",
      additionalLitres: "300",
      additionalApprovedBy: "AYG",
    });
    expect(confirmed.containerPending).toBe(false);
    expect(confirmed.initialLitres).toBe(50);
    expect(confirmed.additionalLitres).toBe(300);
    expect(confirmed.litres).toBe(350);
    expect(confirmed.additionalPricePerLitre).toBe(185.5);
    expect(confirmed.additionalTotalCost).toBe(55650);
    expect(confirmed.totalCost).toBe(64925);
    expect(confirmed.additionalGivenByName).toBe("Pump One");
    expect(confirmed.additionalApprovedBy).toBe("AYG");
    expect(prisma.fuelRecord.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        containerPending: false,
        initialLitres: 50,
        additionalLitres: 300,
        litres: 350,
        totalCost: 64925,
        additionalApprovedBy: "AYG",
        additionalGivenByName: "Pump One",
      }),
    }));

    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{
      containerKey: "DMOU1000001",
      litres: 350,
      pricePerLitre: 185.5,
      totalCost: 64925,
      truckNumber: "KDD281R",
      fuelingDate: "2026-12-26",
      cargoType: "CONTAINERIZED",
      containerPending: false,
    }] as never);
    const { pumpFuelForContainer } = await import("../src/server/fuel-store");
    await expect(pumpFuelForContainer("DMOU1000001")).resolves.toMatchObject({ litres: 350, totalCost: 64925 });
    expect(prisma.trip.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "trip-1" },
      data: expect.objectContaining({ fuelLitres: 350, fuelTotal: 64925 }),
    }));

    const slip = fuelSlipFromRecord(confirmed);
    expect(slip.rows.find((row) => row.label === "Initial Issue")?.value).toContain("50.00 L");
    expect(slip.rows.find((row) => row.label === "Balance / Additional Fuel at Confirmation")?.value).toContain("+300.00 L");
    expect(slip.rows.find((row) => row.label === "Combined Total")?.value).toBe("350.00 L");

    vi.mocked(prisma.fuelRecord.findMany).mockImplementation(async (args?: { where?: { containerPending?: boolean; containerKey?: string } }) => {
      if (args?.where?.containerPending === true) return [] as never;
      if (args?.where?.containerKey === "DMOU1000001") return [{ id: "fuel-pending", containerKey: "DMOU1000001", containerPending: false }] as never;
      return [] as never;
    });
    await expect(createFuelRecord(pump, {
      truckId: "truck-ck",
      fuelingDate: "2026-12-26",
      containerNumber: "DMOU1000001",
      litres: "40",
      approvedBy: "AYG",
    }, now)).rejects.toMatchObject({ message: CONTAINER_ALREADY_FUELED, status: 400 });

    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU2000001", bl: { blNumber: "DEMOBL-C20", consignee: { name: "DEMO Ridge Plant Co" } } }] as never);
    const unlocked = await createFuelRecord(pump, {
      truckId: "truck-ck",
      fuelingDate: "2026-12-26",
      containerNumber: "DMOU2000001",
      litres: "40",
      approvedBy: "AYG",
    }, now);
    expect(unlocked.containerNumber).toBe("DMOU2000001");
  });

  it("rejects additional fuel when Approved By is blank", async () => {
    await expect(confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "DMOU1000001",
      additionalLitres: "300",
      additionalApprovedBy: "",
    })).rejects.toMatchObject({ message: "Approved By is required when additional fuel is added.", status: 400 });
    expect(prisma.fuelRecord.update).not.toHaveBeenCalled();
  });

  it("rejects additional fuel when the EPRA price is expired and still allows a 0 L confirmation", async () => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 185.5,
      cycleStart: "2026-11-15",
      confirmedAt: new Date("2026-11-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    await expect(confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "DMOU1000001",
      additionalLitres: "300",
      additionalApprovedBy: "AYG",
    })).rejects.toMatchObject({ message: EPRA_PRICE_EXPIRED, status: 400 });
    expect(prisma.fuelRecord.update).not.toHaveBeenCalled();

    const confirmed = await confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "DMOU1000001",
      additionalLitres: "0",
    });
    expect(confirmed.containerPending).toBe(false);
    expect(confirmed.litres).toBe(50);
    expect(confirmed.totalCost).toBe(9275);
    expect(confirmed.additionalLitres).toBe(0);
  });

  it("keeps the initial 50 L when confirmation adds 0 L", async () => {
    const confirmed = await confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "DMOU1000001",
      additionalLitres: "0",
    });
    expect(confirmed.containerPending).toBe(false);
    expect(confirmed.litres).toBe(50);
    expect(confirmed.totalCost).toBe(9275);
    expect(confirmed.additionalLitres).toBe(0);
    expect(fuelSlipFromRecord(confirmed).rows.find((row) => row.label === "Litres")?.value).toBe("50.00 L");
    expect(fuelSlipFromRecord(confirmed).rows.some((row) => row.label === "Initial Issue")).toBe(false);
  });
});
