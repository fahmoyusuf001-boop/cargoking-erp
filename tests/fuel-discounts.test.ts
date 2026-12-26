import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { DISCOUNT_REVIEW_ALERT, discountedPumpPrice, fuelingInCycle } from "../src/lib/fuel-records";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn(), create: vi.fn() },
    fuelCompany: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(async () => 1), createMany: vi.fn() },
    fuelCompanyDiscount: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    fuelRecord: { findMany: vi.fn(async () => []), update: vi.fn(), create: vi.fn() },
    trip: { findMany: vi.fn(), update: vi.fn() },
    truck: { findUnique: vi.fn(), findMany: vi.fn() },
    container: { findMany: vi.fn(async () => [{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }]) },
  },
}));

import { prisma } from "@/lib/prisma";
import { approveCompanyDiscount, createFuelRecord, fuelDeskData, saveEpraPrice } from "../src/server/fuel-store";

const admin = makePrincipal(["OWNER"], { id: "admin", name: "Admin" });
const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk", name: "Clerk" });

const currentPrice = {
  pricePerLitre: 185.5,
  buyingPricePerLitre: 170,
  cycleStart: "2026-12-15",
  confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
  updatedByName: "Admin",
};

describe("company fuel discounts", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue(currentPrice as never);
    vi.mocked(prisma.fuelCompany.findUnique).mockResolvedValue({ id: "co-jeraar", name: "JERAAR" } as never);
    vi.mocked(prisma.fuelCompanyDiscount.create).mockClear();
    vi.mocked(prisma.fuelCompanyDiscount.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "disc-1", ...data }) as never);
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => [],
    ) as never);
    vi.mocked(prisma.fuelRecord.update).mockResolvedValue({} as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
  });

  it("reprices only the current EPRA cycle when Admin approves a company discount", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([
      { id: "now", fuelingDate: "2026-12-20", truckCompany: "JERAAR", litres: 100, pricePerLitre: 185.5, basePumpPricePerLitre: 185.5, buyingPricePerLitre: 170, containerKey: "MSCU1234567" },
      { id: "old", fuelingDate: "2026-12-10", truckCompany: "JERAAR", litres: 80, pricePerLitre: 180, basePumpPricePerLitre: 180, buyingPricePerLitre: 165, containerKey: "TGHU7654321" },
    ] as never);
    await approveCompanyDiscount(admin, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "AYG" });
    expect(prisma.fuelRecord.update).toHaveBeenCalledTimes(1);
    expect(prisma.fuelRecord.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "now" },
      data: expect.objectContaining({ discountPerLitre: 4, pricePerLitre: 181.5, totalCost: 18150 }),
    }));
    expect(fuelingInCycle("2026-12-10", "2026-12-15")).toBe(false);
  });

  it("charges a new fueling at the EPRA price minus the company discount", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "truck-1", registration: "KDD281R", ownerName: "Jane", truckCompany: "JERAAR", status: "AVAILABLE" } as never);
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue({ discountPerLitre: 4, reviewStatus: "APPROVED" } as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-1", blNumber: "", consignee: "", ...data }) as never);
    const saved = await createFuelRecord(pump, {
      truckId: "truck-1",
      fuelingDate: "2026-12-25",
      containerNumber: "MSCU1234567",
      litres: "100",
      approvedBy: "AYG",
    }, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.pricePerLitre).toBe(181.5);
    expect(saved.discountPerLitre).toBe(4);
    expect(saved.basePumpPricePerLitre).toBe(185.5);
    expect(saved.buyingPricePerLitre).toBeUndefined();
    expect(discountedPumpPrice(185.5, 4)).toBe(181.5);
  });

  it("rejects a discount outside 0 to 6 and a missing approver", async () => {
    await expect(approveCompanyDiscount(admin, { companyName: "JERAAR", discountPerLitre: "7", approvedBy: "AYG" })).rejects.toMatchObject({ status: 400 });
    await expect(approveCompanyDiscount(admin, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "" })).rejects.toMatchObject({ status: 400 });
    expect(prisma.fuelCompanyDiscount.create).not.toHaveBeenCalled();
  });

  it("marks prior discounts for review when a new EPRA cycle price is saved", async () => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({ ...currentPrice, cycleStart: "2026-11-15" } as never);
    vi.mocked(prisma.epraFuelPrice.create).mockResolvedValue({} as never);
    vi.mocked(prisma.fuelCompanyDiscount.updateMany).mockResolvedValue({ count: 1 } as never);
    const saved = await saveEpraPrice(admin, { pricePerLitre: "186", buyingPricePerLitre: "171" });
    expect(saved.discountReviewNeeded).toBe(true);
    expect(prisma.fuelCompanyDiscount.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { reviewStatus: "NEEDS_REVIEW" },
    }));
    expect(DISCOUNT_REVIEW_ALERT).toContain("review and re-approve Company Discounts");
  });

  it("hides buying price and discounts from Pump Attendants and refuses non-Admin approval", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{
      id: "fuel-1",
      fuelingDate: "2026-12-20",
      truckNumber: "KDD281R",
      truckOwner: "Jane",
      truckCompany: "JERAAR",
      containerNumber: "MSCU1234567",
      containerKey: "MSCU1234567",
      blNumber: "",
      consignee: "",
      litres: 100,
      pricePerLitre: 181.5,
      basePumpPricePerLitre: 185.5,
      discountPerLitre: 4,
      buyingPricePerLitre: 170,
      totalCost: 18150,
      givenBy: "Pump",
      approvedBy: "AYG",
    }] as never);
    vi.mocked(prisma.fuelCompany.findMany).mockResolvedValue([{ name: "JERAAR" }] as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([{ companyName: "JERAAR", discountPerLitre: 4, approvedBy: "AYG", cycleStart: "2026-12-15", reviewStatus: "APPROVED", approvedAt: new Date() }] as never);
    const desk = await fuelDeskData(pump);
    expect(desk.price).not.toHaveProperty("buyingPricePerLitre");
    expect(desk.records[0]).not.toHaveProperty("buyingPricePerLitre");
    expect(desk.discounts).toEqual([]);
    expect(desk.discountReviewNeeded).toBe(false);
    await expect(approveCompanyDiscount(pump, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "AYG" })).rejects.toMatchObject({ status: 403 });
    await expect(approveCompanyDiscount(clerk, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "AYG" })).rejects.toMatchObject({ status: 403 });
  });
});
