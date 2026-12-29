import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal, canSeeFuelProfit } from "../src/lib/permissions";
import {
  additionalFuelIssueDate,
  fuelConsumptionAnalytics,
  fuelDailyTotals,
  fuelDateRangeError,
  fuelIssueSlices,
  fuelRangePreset,
  fuelSlicesReconcile,
  FUEL_RANGE_INVALID,
  type FuelRecordView,
} from "../src/lib/fuel-records";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn(), create: vi.fn() },
    fuelCompany: { findMany: vi.fn(async () => []), count: vi.fn(async () => 1), createMany: vi.fn() },
    fuelCompanyDiscount: { findMany: vi.fn(async () => []), updateMany: vi.fn() },
    fuelRecord: { findMany: vi.fn(async () => []), update: vi.fn() },
    truck: { findMany: vi.fn(async () => []) },
    trip: { findMany: vi.fn(async () => []) },
    container: { findMany: vi.fn(async () => []) },
    billOfLading: { findMany: vi.fn(async () => []) },
  },
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { fuelAnalytics, fuelDailyReport, fuelDeskData, saveEpraPrice } from "../src/server/fuel-store";

const sample = (patch: Partial<FuelRecordView>): FuelRecordView => ({
  id: patch.id || "1",
  fuelingDate: patch.fuelingDate || "2026-12-20",
  truckNumber: patch.truckNumber || "KAA 123A",
  truckOwner: patch.truckOwner || "Owner",
  truckCompany: patch.truckCompany || "Cargoking Express Limited",
  containerNumber: patch.containerNumber || "MSCU1234567",
  containerKey: patch.containerKey || "MSCU1234567",
  cargoType: patch.cargoType || "CONTAINERIZED",
  loadNote: patch.loadNote || "",
  blNumber: patch.blNumber || "",
  consignee: "",
  litres: patch.litres ?? 300,
  pricePerLitre: patch.pricePerLitre ?? 180,
  basePumpPricePerLitre: 180,
  discountPerLitre: patch.discountPerLitre ?? 0,
  buyingPricePerLitre: patch.buyingPricePerLitre,
  totalCost: patch.totalCost ?? 54000,
  givenBy: "Pump",
  approvedBy: "AYG",
  containerPending: patch.containerPending,
  initialLitres: patch.initialLitres,
  additionalLitres: patch.additionalLitres,
  additionalPricePerLitre: patch.additionalPricePerLitre,
  additionalTotalCost: patch.additionalTotalCost,
  additionalIssuedAt: patch.additionalIssuedAt,
});

const admin = makePrincipal(["OWNER"], { id: "admin", name: "Admin", email: "admin@cargokingexp.co.ke" });
const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "super", name: "Super", email: "lead@cargokingexp.co.ke" });
const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk", name: "Clerk" });

const topUp = sample({
  id: "top",
  fuelingDate: "2026-12-30",
  litres: 350,
  totalCost: 64925,
  pricePerLitre: 185.5,
  buyingPricePerLitre: 170,
  initialLitres: 50,
  additionalLitres: 300,
  additionalPricePerLitre: 180,
  additionalTotalCost: 54000,
  additionalIssuedAt: "2026-12-31T21:30:00.000Z",
});

describe("daily fuel totals", () => {
  it("groups litres and value by day, newest first, with a range total", () => {
    const rows = [
      sample({ id: "a", fuelingDate: "2026-12-28", litres: 100, totalCost: 18000 }),
      sample({ id: "b", fuelingDate: "2026-12-29", litres: 50, totalCost: 9000, cargoType: "LOOSE", containerNumber: "", containerKey: "" }),
      sample({ id: "c", fuelingDate: "2026-12-29", litres: 80, totalCost: 14400, containerPending: true, containerNumber: "", containerKey: "" }),
    ];
    const report = fuelDailyTotals(rows, "2026-12-28", "2026-12-29");
    expect(report.error).toBeNull();
    expect(report.days.map((day) => day.date)).toEqual(["2026-12-29", "2026-12-28"]);
    expect(report.days[0]).toMatchObject({ label: "Tue 29/12/2026", fuelings: 2, litres: 130, spend: 23400 });
    expect(report.days[1]).toMatchObject({ fuelings: 1, litres: 100, spend: 18000 });
    expect(report.totals).toMatchObject({ fuelings: 3, litres: 230, spend: 41400 });
    expect(report.totals).not.toHaveProperty("profit");
  });

  it("keeps an inclusive range across a month boundary and rejects From after To inline", () => {
    expect(fuelRangePreset("last-7", "2026-12-29")).toEqual({ from: "2026-12-23", to: "2026-12-29" });
    expect(fuelRangePreset("this-week", "2026-12-29")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(fuelRangePreset("this-month", "2026-12-29")).toEqual({ from: "2026-12-01", to: "2026-12-29" });
    const rows = [
      sample({ id: "dec", fuelingDate: "2026-12-31", litres: 40, totalCost: 7200 }),
      sample({ id: "jan", fuelingDate: "2027-01-01", litres: 60, totalCost: 10800 }),
    ];
    const report = fuelDailyTotals(rows, "2026-12-31", "2027-01-01");
    expect(report.days.map((day) => [day.date, day.litres])).toEqual([["2027-01-01", 60], ["2026-12-31", 40]]);
    expect(report.totals.litres).toBe(100);
    expect(fuelDateRangeError("2027-01-02", "2027-01-01")).toBe(FUEL_RANGE_INVALID);
    expect(fuelDailyTotals(rows, "2027-01-02", "2027-01-01").error).toBe(FUEL_RANGE_INVALID);
  });

  it("counts top-up litres on the Africa/Nairobi date of additionalIssuedAt, including the UTC/EAT boundary", () => {
    expect(additionalFuelIssueDate(topUp)).toBe("2027-01-01");
    expect(additionalFuelIssueDate({ fuelingDate: "2026-12-30", additionalIssuedAt: "2026-12-31T20:30:00.000Z" })).toBe("2026-12-31");
    expect(additionalFuelIssueDate({ fuelingDate: "2026-12-30", additionalIssuedAt: "" })).toBe("2026-12-30");
    const slices = fuelIssueSlices(topUp);
    expect(slices).toEqual([
      expect.objectContaining({ date: "2026-12-30", litres: 50, cost: 10925, kind: "initial" }),
      expect.objectContaining({ date: "2027-01-01", litres: 300, cost: 54000, kind: "additional" }),
    ]);
    expect(fuelSlicesReconcile(topUp)).toBe(true);
    const december = fuelDailyTotals([topUp], "2026-12-30", "2026-12-31");
    expect(december.days.find((day) => day.date === "2026-12-30")).toMatchObject({ fuelings: 1, litres: 50, spend: 10925 });
    expect(december.totals.litres).toBe(50);
    const january = fuelDailyTotals([topUp], "2027-01-01", "2027-01-01");
    expect(january.days[0]).toMatchObject({ fuelings: 1, litres: 300, spend: 54000 });
  });

  it("reconciles after admin edits or missing top-up fields", () => {
    const edited = sample({
      id: "edit",
      fuelingDate: "2026-12-20",
      litres: 400,
      totalCost: 74000,
      initialLitres: 50,
      additionalLitres: 300,
      additionalTotalCost: 54000,
      additionalIssuedAt: "2026-12-22T08:00:00.000Z",
    });
    const slices = fuelIssueSlices(edited);
    expect(slices.reduce((sum, slice) => sum + slice.litres, 0)).toBe(400);
    expect(slices.reduce((sum, slice) => sum + slice.cost, 0)).toBe(74000);
    expect(fuelSlicesReconcile(edited)).toBe(true);
    const missing = sample({
      id: "missing",
      fuelingDate: "2026-12-18",
      litres: 120,
      totalCost: 21600,
      additionalLitres: 20,
      additionalIssuedAt: "",
    });
    expect(fuelIssueSlices(missing).every((slice) => slice.date === "2026-12-18")).toBe(true);
    expect(fuelSlicesReconcile(missing)).toBe(true);
    expect(fuelDailyTotals([missing], "2026-12-18", "2026-12-18").totals.litres).toBe(120);
  });

  it("uses the same top-up dating in monthly consumption analytics", () => {
    const analytics = fuelConsumptionAnalytics([
      sample({ id: "plain", fuelingDate: "2026-12-20", litres: 100, totalCost: 18000 }),
      topUp,
    ], "2026-12");
    expect(analytics.litres).toBe(150);
    expect(analytics.peakDay).toEqual({ date: "2026-12-20", litres: 100 });
    const january = fuelConsumptionAnalytics([topUp], "2027-01");
    expect(january.litres).toBe(300);
    expect(january.peakDay).toEqual({ date: "2027-01-01", litres: 300 });
  });

  it("computes profit from each part's selling value and flags litres with no buying price", () => {
    const report = fuelDailyTotals([
      topUp,
      sample({ id: "nobuy", fuelingDate: "2027-01-01", litres: 10, totalCost: 1800, buyingPricePerLitre: null }),
    ], "2026-12-30", "2027-01-01", true);
    const first = report.days.find((day) => day.date === "2026-12-30");
    const topUpDay = report.days.find((day) => day.date === "2027-01-01");
    expect(first?.profit).toBe(2425);
    expect(topUpDay?.profit).toBe(3000);
    expect(topUpDay?.profitIncomplete).toBe(true);
    expect(topUpDay?.unpricedLitres).toBe(10);
    expect(report.totals.profit).toBe(5425);
    expect(report.totals.profitIncomplete).toBe(true);
    expect(report.totals.unpricedLitres).toBe(10);
  });
});

describe("daily fuel totals access and buying price", () => {
  const stored = {
    id: "fuel-1",
    fuelingDate: "2026-12-20",
    truckNumber: "KDD281R",
    truckOwner: "Jane",
    truckCompany: "JERAAR",
    containerNumber: "MSCU1234567",
    containerKey: "MSCU1234567",
    cargoType: "CONTAINERIZED",
    loadNote: "",
    blNumber: "",
    consignee: "",
    litres: 100,
    pricePerLitre: 185.5,
    basePumpPricePerLitre: 185.5,
    discountPerLitre: 0,
    buyingPricePerLitre: 170,
    totalCost: 18550,
    givenBy: "Pump",
    approvedBy: "AYG",
    additionalLitres: 0,
    additionalTotalCost: 0,
  };

  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 185.5,
      buyingPricePerLitre: 170,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.epraFuelPrice.create).mockReset();
    vi.mocked(prisma.epraFuelPrice.create).mockResolvedValue({} as never);
    vi.mocked(prisma.fuelCompany.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelCompany.count).mockResolvedValue(1);
    vi.mocked(prisma.fuelCompanyDiscount.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([stored] as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(async () => [], async () => []) as never);
  });

  it("treats OWNER as ordinary Admin and SUPER_ADMIN or OWNER_EMAIL as Super Admin", () => {
    expect(canSeeFuelProfit(admin)).toBe(false);
    expect(canSeeFuelProfit(superAdmin)).toBe(true);
    expect(canSeeFuelProfit(pump)).toBe(false);
    process.env.OWNER_EMAIL = "fahmoyusuf001@gmail.com";
    expect(canSeeFuelProfit(makePrincipal(["OWNER"], { email: "fahmoyusuf001@gmail.com" }))).toBe(true);
    delete process.env.OWNER_EMAIL;
  });

  it("hides buying price and profit from ordinary Admin page data and APIs, and shows them to Super Admin", async () => {
    const adminDesk = await fuelDeskData(admin);
    expect(adminDesk.price).not.toHaveProperty("buyingPricePerLitre");
    expect(adminDesk.records[0]).not.toHaveProperty("buyingPricePerLitre");
    expect(JSON.stringify(adminDesk)).not.toMatch(/buyingPricePerLitre/);

    const superDesk = await fuelDeskData(superAdmin);
    expect(superDesk.price).toMatchObject({ buyingPricePerLitre: 170 });
    expect(superDesk.records[0]).toMatchObject({ buyingPricePerLitre: 170 });

    const adminAnalytics = await fuelAnalytics(admin, "2026-12");
    expect(adminAnalytics).not.toHaveProperty("profit");
    expect(adminAnalytics).not.toHaveProperty("margin");
    expect(adminAnalytics.weeks[2]).not.toHaveProperty("profit");
    expect(adminAnalytics.companies[0]).not.toHaveProperty("profit");
    expect(adminAnalytics.discountsGiven).toBe(0);

    const superAnalytics = await fuelAnalytics(superAdmin, "2026-12");
    expect(superAnalytics).toMatchObject({ profit: 1550, margin: 15.5 });

    const adminDaily = await fuelDailyReport(admin, "2026-12-20", "2026-12-20");
    expect(adminDaily.totals).not.toHaveProperty("profit");
    expect(adminDaily.days[0]).not.toHaveProperty("profit");
    expect(JSON.stringify(adminDaily)).not.toMatch(/profit|buyingPrice|margin/);

    const superDaily = await fuelDailyReport(superAdmin, "2026-12-20", "2026-12-20");
    expect(superDaily.totals).toMatchObject({ litres: 100, spend: 18550, profit: 1550, margin: 15.5 });
  });

  it("lets Admin load daily totals and refuses Pump Attendant and Transport staff", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { GET } = await import("../src/app/api/fuel/daily/route");
    vi.mocked(getCurrentUser).mockResolvedValue(admin);
    const allowed = await GET(new Request("http://local/api/fuel/daily?from=2026-12-20&to=2026-12-20"));
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ totals: { litres: 100 } });

    for (const user of [pump, clerk]) {
      vi.mocked(getCurrentUser).mockResolvedValue(user);
      const denied = await GET(new Request("http://local/api/fuel/daily?from=2026-12-20&to=2026-12-20"));
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ error: "Only Admin can view daily fuel totals." });
    }
  });

  it("preserves the stored buying price when ordinary Admin updates the EPRA selling price", async () => {
    await saveEpraPrice(admin, { pricePerLitre: "190", buyingPricePerLitre: "999" });
    expect(prisma.epraFuelPrice.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pricePerLitre: 190, buyingPricePerLitre: 170 }),
    }));
    await saveEpraPrice(admin, { confirmSame: true, buyingPricePerLitre: "1" });
    expect(prisma.epraFuelPrice.create).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pricePerLitre: 185.5, buyingPricePerLitre: 170 }),
    }));
    await saveEpraPrice(superAdmin, { pricePerLitre: "190", buyingPricePerLitre: "171" });
    expect(prisma.epraFuelPrice.create).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pricePerLitre: 190, buyingPricePerLitre: 171 }),
    }));
  });

  it("does not return buying price from the discounts API to ordinary Admin", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const { GET } = await import("../src/app/api/fuel/discount/route");
    vi.mocked(getCurrentUser).mockResolvedValue(admin);
    const adminBody = await (await GET()).json() as Record<string, unknown>;
    expect(adminBody).not.toHaveProperty("buyingPricePerLitre");
    vi.mocked(getCurrentUser).mockResolvedValue(superAdmin);
    const superBody = await (await GET()).json() as Record<string, unknown>;
    expect(superBody.buyingPricePerLitre).toBe(170);
  });
});
