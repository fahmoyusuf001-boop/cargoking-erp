import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { DISCOUNT_REVIEW_ALERT, DISCOUNT_REVIEW_LOCK, EPRA_PRICE_EXPIRED, discountReviewLocksFuel, discountedPumpPrice, fuelingInCycle } from "../src/lib/fuel-records";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn(), create: vi.fn() },
    fuelCompany: { findUnique: vi.fn(), findMany: vi.fn(async () => [{ id: "co-jeraar", name: "JERAAR" }]), count: vi.fn(async () => 1), createMany: vi.fn(), deleteMany: vi.fn(async () => ({ count: 0 })) },
    fuelCompanyDiscount: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn(async () => []), updateMany: vi.fn() },
    fuelRecord: { findMany: vi.fn(async () => []), update: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    trip: { findMany: vi.fn(), update: vi.fn() },
    truck: { findUnique: vi.fn(), findMany: vi.fn() },
    container: { findMany: vi.fn(async () => [{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }]) },
    billOfLading: { findMany: vi.fn(async () => []) },
  },
}));

import { prisma } from "@/lib/prisma";
import { approveCompanyDiscount, confirmPendingFuel, createFuelRecord, fuelDeskData, saveEpraPrice } from "../src/server/fuel-store";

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
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([] as never);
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
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([{ companyName: "JERAAR", cycleStart: "2026-12-15", discountPerLitre: 4, reviewStatus: "APPROVED", approvedAt: new Date() }] as never);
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
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([{ companyName: "JERAAR", discountPerLitre: 4, cycleStart: "2026-11-15", reviewStatus: "NEEDS_REVIEW", approvedAt: new Date("2026-11-15T09:00:00.000Z") }] as never);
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
    expect(desk.discountReviewLocked).toBe(false);
    await expect(approveCompanyDiscount(pump, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "AYG" })).rejects.toMatchObject({ status: 403 });
    await expect(approveCompanyDiscount(clerk, { companyName: "JERAAR", discountPerLitre: "4", approvedBy: "AYG" })).rejects.toMatchObject({ status: 403 });
  });
});

const priorDiscount = {
  companyName: "JERAAR",
  discountPerLitre: 4,
  cycleStart: "2026-11-15",
  reviewStatus: "NEEDS_REVIEW",
  approvedAt: new Date("2026-11-20T09:00:00.000Z"),
  approvedBy: "AYG",
};

const fuelFields = {
  truckId: "truck-1",
  fuelingDate: "2026-12-25",
  containerNumber: "MSCU1234567",
  litres: "100",
  approvedBy: "AYG",
};

describe("discount review lock", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue(currentPrice as never);
    vi.mocked(prisma.fuelCompany.findUnique).mockResolvedValue({ id: "co-jeraar", name: "JERAAR" } as never);
    vi.mocked(prisma.fuelCompany.findMany).mockResolvedValue([{ name: "JERAAR" }, { name: "BSH Logistics" }] as never);
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([priorDiscount] as never);
    vi.mocked(prisma.fuelCompanyDiscount.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "disc-1", ...data }) as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.create).mockReset();
    vi.mocked(prisma.fuelRecord.update).mockReset();
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "truck-1", registration: "KDD281R", ownerName: "Jane", truckCompany: "JERAAR", ownerCompany: "CARGOKING", status: "AVAILABLE" } as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }] as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([{ blNumber: "LOOSEBL100", cargoType: "LOOSE", consignee: { name: "DEMO Mill" } }] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => vi.mocked(prisma.billOfLading.findMany)() as never,
    ) as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
  });

  it("locks every new fuel path while a carried-over discount is unreviewed", async () => {
    expect(discountReviewLocksFuel([priorDiscount], "2026-12-15")).toBe(true);
    expect(DISCOUNT_REVIEW_LOCK).toMatch(/follow up with Admin/);
    expect(DISCOUNT_REVIEW_LOCK).not.toMatch(/\d/);

    await expect(createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: DISCOUNT_REVIEW_LOCK, status: 400 });
    await expect(createFuelRecord(pump, { ...fuelFields, cargoType: "LOOSE", containerNumber: "", blNumber: "LOOSEBL100" }, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: DISCOUNT_REVIEW_LOCK, status: 400 });
    await expect(createFuelRecord(pump, { ...fuelFields, containerPending: "1", containerNumber: "" }, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: DISCOUNT_REVIEW_LOCK, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();

    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({
      id: "fuel-pending",
      containerPending: true,
      truckNumber: "KDD281R",
      truckCompany: "JERAAR",
      fuelingDate: "2026-12-20",
      litres: 50,
      totalCost: 9275,
    } as never);
    await expect(confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "MSCU1234567",
      additionalLitres: "20",
      additionalApprovedBy: "AYG",
    })).rejects.toMatchObject({ message: DISCOUNT_REVIEW_LOCK, status: 400 });
    expect(prisma.fuelRecord.update).not.toHaveBeenCalled();
  });

  it("still lets the pump team confirm a pending container when no extra fuel is issued", async () => {
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({
      id: "fuel-pending",
      containerPending: true,
      truckNumber: "KDD281R",
      truckCompany: "JERAAR",
      fuelingDate: "2026-12-20",
      litres: 50,
      pricePerLitre: 185.5,
      totalCost: 9275,
      givenBy: "Pump One",
      approvedBy: "AYG",
    } as never);
    vi.mocked(prisma.fuelRecord.update).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "fuel-pending",
      fuelingDate: "2026-12-20",
      truckNumber: "KDD281R",
      truckOwner: "Jane",
      truckCompany: "JERAAR",
      litres: 50,
      pricePerLitre: 185.5,
      totalCost: 9275,
      givenBy: "Pump One",
      approvedBy: "AYG",
      ...data,
    }) as never);
    const confirmed = await confirmPendingFuel(pump, "fuel-pending", {
      cargoType: "CONTAINERIZED",
      containerNumber: "MSCU1234567",
      additionalLitres: "0",
    });
    expect(confirmed.containerPending).toBe(false);
    expect(confirmed.litres).toBe(50);
  });

  it("keeps the expired-price lock even when no discounts need review", async () => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({ ...currentPrice, cycleStart: "2026-11-15", confirmedAt: new Date("2026-11-15T09:00:00.000Z") } as never);
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([] as never);
    await expect(createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: EPRA_PRICE_EXPIRED, status: 400 });
  });

  it("does not lock fueling when there are no discounts to review", async () => {
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-1", blNumber: "", consignee: "", ...data }) as never);
    const saved = await createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.litres).toBe(100);
  });

  it("does not require review after a discount was removed with 0", async () => {
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([
      { ...priorDiscount, discountPerLitre: 4, reviewStatus: "NEEDS_REVIEW", approvedAt: new Date("2026-11-20T09:00:00.000Z") },
      { companyName: "JERAAR", discountPerLitre: 0, cycleStart: "2026-11-15", reviewStatus: "REMOVED", approvedAt: new Date("2026-12-01T09:00:00.000Z"), approvedBy: "AYG" },
    ] as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-1", blNumber: "", consignee: "", ...data }) as never);
    const saved = await createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.pricePerLitre).toBe(185.5);
    const desk = await fuelDeskData(admin);
    expect(desk.discountReviewNeeded).toBe(false);
    expect(desk.discountReviewLocked).toBe(false);
  });

  it("stays locked until every carried-over discount is re-approved or removed", async () => {
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([
      priorDiscount,
      { companyName: "BSH Logistics", discountPerLitre: 2, cycleStart: "2026-11-15", reviewStatus: "NEEDS_REVIEW", approvedAt: new Date("2026-11-21T09:00:00.000Z"), approvedBy: "AYG" },
      { companyName: "JERAAR", discountPerLitre: 4, cycleStart: "2026-12-15", reviewStatus: "APPROVED", approvedAt: new Date("2026-12-16T09:00:00.000Z"), approvedBy: "AYG" },
    ] as never);
    await expect(createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: DISCOUNT_REVIEW_LOCK, status: 400 });

    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([
      priorDiscount,
      { companyName: "BSH Logistics", discountPerLitre: 2, cycleStart: "2026-11-15", reviewStatus: "NEEDS_REVIEW", approvedAt: new Date("2026-11-21T09:00:00.000Z"), approvedBy: "AYG" },
      { companyName: "JERAAR", discountPerLitre: 5, cycleStart: "2026-12-15", reviewStatus: "APPROVED", approvedAt: new Date("2026-12-16T09:00:00.000Z"), approvedBy: "AYG" },
      { companyName: "BSH Logistics", discountPerLitre: 0, cycleStart: "2026-12-15", reviewStatus: "REMOVED", approvedAt: new Date("2026-12-16T10:00:00.000Z"), approvedBy: "AYG" },
    ] as never);
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([{ companyName: "JERAAR", cycleStart: "2026-12-15", discountPerLitre: 5, reviewStatus: "APPROVED", approvedAt: new Date() }] as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-1", blNumber: "", consignee: "", ...data }) as never);
    const saved = await createFuelRecord(pump, fuelFields, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.discountPerLitre).toBe(5);
    expect(saved.pricePerLitre).toBe(180.5);
  });

  it("lets Admin save the price and review discounts while fueling is locked, without showing amounts to pump", async () => {
    vi.mocked(prisma.epraFuelPrice.create).mockResolvedValue({} as never);
    vi.mocked(prisma.fuelCompanyDiscount.updateMany).mockResolvedValue({ count: 1 } as never);
    const savedPrice = await saveEpraPrice(admin, { pricePerLitre: "186", buyingPricePerLitre: "171" });
    expect(savedPrice.pricePerLitre).toBe(186);
    const approved = await approveCompanyDiscount(admin, { companyName: "JERAAR", discountPerLitre: "3", approvedBy: "AYG" });
    expect(approved.discountPerLitre).toBe(3);

    const pumpDesk = await fuelDeskData(pump);
    expect(pumpDesk.discountReviewLocked).toBe(true);
    expect(pumpDesk.discountReviewNeeded).toBe(false);
    expect(pumpDesk.discounts).toEqual([]);
    expect(pumpDesk.price).not.toHaveProperty("buyingPricePerLitre");
    expect(JSON.stringify(pumpDesk.discounts)).not.toMatch(/discountPerLitre/);

    const adminDesk = await fuelDeskData(admin);
    expect(adminDesk.discountReviewNeeded).toBe(true);
    expect(adminDesk.discountReviewLocked).toBe(true);
    expect(adminDesk.discounts[0]).toMatchObject({ companyName: "JERAAR", discountPerLitre: 4 });
    expect(adminDesk.price).not.toHaveProperty("buyingPricePerLitre");
  });
});
