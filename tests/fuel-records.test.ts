import { describe, expect, it, vi } from "vitest";
import { makePrincipal, canCreateFuelRecord, canManageFuelRecords, canSeeFuelRecords, fuelOnlyPathAllowed, isFuelOnlyUser, officeLinks } from "../src/lib/permissions";
import {
  CONTAINER_ALREADY_FUELED,
  DISCOUNT_REVIEW_LOCK,
  EPRA_PRICE_EXPIRED,
  discountReviewLocksFuel,
  TRUCK_NOT_REGISTERED,
  epraCycleStart,
  epraPriceActive,
  fuelConsumptionAnalytics,
  fuelMonthLabel,
  fuelMonthWeeks,
  fuelPaidByContainer,
  fuelPaidLabel,
  groupFuelByCompany,
  priorFuelWarning,
  fuelMonthSummary,
  recordsInMonth,
  searchFuelRecords,
  type FuelRecordView,
} from "../src/lib/fuel-records";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/fuel-store", () => ({
  createFuelRecord: vi.fn(),
  updateFuelRecord: vi.fn(),
  deleteFuelRecord: vi.fn(),
  fuelDeskData: vi.fn(async () => ({ records: [] })),
  fuelAnalytics: vi.fn(),
  fuelDailyReport: vi.fn(),
  latestEpraPrice: vi.fn(),
}));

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
  pricePerLitre: 180,
  basePumpPricePerLitre: 180,
  discountPerLitre: 0,
  totalCost: patch.totalCost ?? 54000,
  givenBy: "Pump",
  approvedBy: "AYG",
});

describe("EPRA 15th cycle", () => {
  it("starts the cycle on the 15th and expires a price that was not confirmed for the new cycle", () => {
    expect(epraCycleStart(new Date("2026-12-14T10:00:00+03:00"))).toBe("2026-11-15");
    expect(epraCycleStart(new Date("2026-12-15T00:30:00+03:00"))).toBe("2026-12-15");
    expect(epraCycleStart(new Date("2026-12-25T08:00:00+03:00"))).toBe("2026-12-15");
    const november = { cycleStart: "2026-11-15", confirmedAt: "2026-11-15T08:00:00.000Z" };
    expect(epraPriceActive(november, new Date("2026-12-14T12:00:00+03:00"))).toBe(true);
    expect(epraPriceActive(november, new Date("2026-12-15T00:10:00+03:00"))).toBe(false);
    expect(epraPriceActive({ cycleStart: "2026-12-15", confirmedAt: "2026-12-15T09:00:00.000Z" }, new Date("2026-12-25T08:00:00+03:00"))).toBe(true);
  });

  it("locks fueling only while a carried-over discount still needs review", () => {
    const prior = { companyName: "JERAAR", discountPerLitre: 4, cycleStart: "2026-11-15", reviewStatus: "NEEDS_REVIEW", approvedAt: "2026-11-20T09:00:00.000Z" };
    expect(discountReviewLocksFuel([prior], "2026-12-15")).toBe(true);
    expect(discountReviewLocksFuel([{ ...prior, cycleStart: "2026-12-15", reviewStatus: "APPROVED" }], "2026-12-15")).toBe(false);
    expect(discountReviewLocksFuel([
      prior,
      { companyName: "JERAAR", discountPerLitre: 0, cycleStart: "2026-12-15", reviewStatus: "REMOVED", approvedAt: "2026-12-16T09:00:00.000Z" },
    ], "2026-12-15")).toBe(false);
    expect(discountReviewLocksFuel([], "2026-12-15")).toBe(false);
    expect(DISCOUNT_REVIEW_LOCK).toContain("follow up with Admin");
  });

  it("blocks a new fuel record with HTTP 400 until Admin confirms the cycle price", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const store = await import("../src/server/fuel-store");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["PUMP_ATTENDANT"], { name: "Pump One" }));
    vi.mocked(store.createFuelRecord).mockRejectedValue(Object.assign(new Error(EPRA_PRICE_EXPIRED), { status: 400 }));
    const { POST } = await import("../src/app/api/fuel/route");
    const blocked = await POST(new Request("http://local/api/fuel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ litres: "300" }) }));
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: EPRA_PRICE_EXPIRED });

    vi.mocked(store.createFuelRecord).mockResolvedValue(sample({}));
    const saved = await POST(new Request("http://local/api/fuel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ litres: "300" }) }));
    expect(saved.status).toBe(200);
  });
});

describe("Pump Attendant access", () => {
  it("lets a Pump Attendant view and create Fuel Records only", async () => {
    const pump = makePrincipal(["PUMP_ATTENDANT"], { name: "Pump One" });
    expect(isFuelOnlyUser(pump)).toBe(true);
    expect(canSeeFuelRecords(pump)).toBe(true);
    expect(canCreateFuelRecord(pump)).toBe(true);
    expect(canManageFuelRecords(pump)).toBe(false);
    expect(officeLinks(pump).map((link) => link.href)).toEqual(["/", "/transport/fuel"]);
    expect(fuelOnlyPathAllowed("/")).toBe(true);
    expect(fuelOnlyPathAllowed("/transport/fuel")).toBe(true);
    expect(fuelOnlyPathAllowed("/accounting")).toBe(false);
    expect(fuelOnlyPathAllowed("/api/transport/trip")).toBe(false);
    expect(fuelOnlyPathAllowed("/api/fuel")).toBe(true);
    expect(fuelOnlyPathAllowed("/ayg-energy-logo.png")).toBe(true);
    expect(canManageFuelRecords(makePrincipal(["OWNER"]))).toBe(true);

    const { getCurrentUser } = await import("../src/lib/session");
    const store = await import("../src/server/fuel-store");
    vi.mocked(getCurrentUser).mockResolvedValue(pump);
    vi.mocked(store.deleteFuelRecord).mockRejectedValue(Object.assign(new Error("Only Admin can delete a fuel record."), { status: 403 }));
    const { POST } = await import("../src/app/api/fuel/route");
    const denied = await POST(new Request("http://local/api/fuel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ intent: "delete", id: "1" }) }));
    expect(denied.status).toBe(403);
  });
});

describe("registered trucks", () => {
  it("rejects fuel for an unregistered truck and snapshots owner and company from a registered truck", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const store = await import("../src/server/fuel-store");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["PUMP_ATTENDANT"], { name: "Pump One" }));
    vi.mocked(store.createFuelRecord).mockRejectedValueOnce(Object.assign(new Error(TRUCK_NOT_REGISTERED), { status: 400 }));
    const { POST } = await import("../src/app/api/fuel/route");
    const blocked = await POST(new Request("http://local/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ truckNumber: "KDD 281R", litres: "120" }),
    }));
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: TRUCK_NOT_REGISTERED });

    vi.mocked(store.createFuelRecord).mockResolvedValueOnce(sample({ truckNumber: "KDD281R", truckOwner: "Jane Owner", truckCompany: "BSH Logistics" }));
    const saved = await POST(new Request("http://local/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ truckId: "truck-1", litres: "120" }),
    }));
    expect(saved.status).toBe(200);
    const body = await saved.json() as { record: { truckOwner: string; truckCompany: string } };
    expect(body.record.truckOwner).toBe("Jane Owner");
    expect(body.record.truckCompany).toBe("BSH Logistics");
    expect(groupFuelByCompany([sample({ truckCompany: body.record.truckCompany, litres: 120, totalCost: 21600 })])[0]).toMatchObject({ company: "BSH Logistics", litres: 120 });
  });

  it("rejects a Pump Attendant POST that fuels the same container twice", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const store = await import("../src/server/fuel-store");
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["PUMP_ATTENDANT"], { name: "Pump One" }));
    vi.mocked(store.createFuelRecord).mockRejectedValueOnce(Object.assign(new Error(CONTAINER_ALREADY_FUELED), { status: 400 }));
    const { POST } = await import("../src/app/api/fuel/route");
    const blocked = await POST(new Request("http://local/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ truckId: "truck-1", containerNumber: "MSCU1234567", litres: "120" }),
    }));
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: CONTAINER_ALREADY_FUELED });
  });
});

describe("monthly fuel grouping", () => {
  it("filters December 2026 and totals each truck company", () => {
    const rows = [
      sample({ id: "a", fuelingDate: "2026-12-02", truckCompany: "Cargoking Express Limited", litres: 100, totalCost: 18000 }),
      sample({ id: "b", fuelingDate: "2026-12-18", truckCompany: "BSH Logistics", litres: 50, totalCost: 9000 }),
      sample({ id: "c", fuelingDate: "2027-01-03", truckCompany: "BSH Logistics", litres: 20, totalCost: 3600 }),
    ];
    expect(fuelMonthLabel("2026-12")).toBe("December 2026");
    const december = recordsInMonth(rows, "2026-12");
    expect(december.map((row) => row.id)).toEqual(["a", "b"]);
    const groups = groupFuelByCompany(december);
    expect(groups.find((group) => group.company === "BSH Logistics")).toMatchObject({ fuelings: 1, litres: 50, spend: 9000 });
    expect(groups.find((group) => group.company === "Cargoking Express Limited")?.rows).toHaveLength(1);
  });

  it("builds the Fuel Paid badge and the duplicate container warning", () => {
    expect(fuelPaidLabel(300)).toBe("Fuel Paid · 300 L");
    expect(fuelPaidByContainer([{ containerKey: "MSCU1234567", litres: 200 }, { containerKey: "MSCU1234567", litres: 100 }])).toEqual({ MSCU1234567: 300 });
    expect(priorFuelWarning([{ fuelingDate: "2026-12-20", litres: 300, truckNumber: "KDD281R" }])).toMatch(/20\/12\/2026/);
    expect(priorFuelWarning([{ fuelingDate: "2026-12-20", litres: 300, truckNumber: "KDD281R" }])).toMatch(/same container cannot be fueled twice/);
  });
});

describe("admin fuel consumption analytics", () => {
  const rows = [
    sample({ id: "a", fuelingDate: "2026-12-02", truckCompany: "Cargoking Express Limited", litres: 100, totalCost: 18000 }),
    sample({ id: "b", fuelingDate: "2026-12-20", truckCompany: "Cargoking Express Limited", litres: 300, totalCost: 55650 }),
    sample({ id: "c", fuelingDate: "2026-12-20", truckCompany: "BSH Logistics", litres: 50, totalCost: 9000 }),
    sample({ id: "d", fuelingDate: "2026-12-30", truckCompany: "BSH Logistics", litres: 80, totalCost: 14800 }),
  ];

  it("splits December into weeks and totals company share, peak day, and daily average", () => {
    expect(fuelMonthWeeks("2026-12").map((week) => week.label)).toEqual([
      "Week 1: 01/12/2026–07/12/2026",
      "Week 2: 08/12/2026–14/12/2026",
      "Week 3: 15/12/2026–21/12/2026",
      "Week 4: 22/12/2026–28/12/2026",
      "Week 5: 29/12/2026–31/12/2026",
    ]);
    const analytics = fuelConsumptionAnalytics(rows, "2026-12");
    expect(analytics.weeks[0]).toMatchObject({ fuelings: 1, litres: 100, avgLitresPerDay: 14.29, spend: 18000 });
    expect(analytics.weeks[2]).toMatchObject({ fuelings: 2, litres: 350, spend: 64650 });
    expect(analytics.weeks[4]).toMatchObject({ fuelings: 1, litres: 80 });
    expect(analytics.peakDay).toEqual({ date: "2026-12-20", litres: 350 });
    expect(analytics.dailyAverage).toBe(17.1);
    expect(analytics.companies.find((company) => company.company === "Cargoking Express Limited")).toMatchObject({ litres: 400, share: 75.5, fuelings: 2 });
    expect(analytics.companies.find((company) => company.company === "BSH Logistics")).toMatchObject({ litres: 130, share: 24.5, fuelings: 2 });
  });

  it("searches a container and a Loose Cargo BL across months with matching totals", () => {
    const ledger = [
      sample({ id: "c1", fuelingDate: "2026-11-18", containerNumber: "TGHU7654321", containerKey: "TGHU7654321", blNumber: "DEMOBL-OPEN", litres: 100, totalCost: 18000 }),
      sample({ id: "c2", fuelingDate: "2026-12-22", containerNumber: "TGHU 7654321", containerKey: "TGHU7654321", blNumber: "DEMOBL-OPEN", litres: 50, totalCost: 9000 }),
      sample({ id: "other", fuelingDate: "2026-12-22", containerNumber: "MSCU1234567", litres: 300, totalCost: 54000 }),
      sample({ id: "l1", fuelingDate: "2026-11-20", cargoType: "LOOSE", containerNumber: "", containerKey: "", blNumber: "DEMOBL-LOOSE", loadNote: "HRC coils", truckNumber: "KCA904L", litres: 180, totalCost: 33390 }),
      sample({ id: "l2", fuelingDate: "2026-12-25", cargoType: "LOOSE", containerNumber: "", containerKey: "", blNumber: "DEMOBL-LOOSE", loadNote: "HRC coils", truckNumber: "KCJ544X", litres: 90, totalCost: 16695 }),
    ];
    const containers = searchFuelRecords(ledger, "tghu7654321", "2026-12");
    expect(containers.map((row) => row.id)).toEqual(["c1", "c2"]);
    expect(fuelMonthSummary(containers)).toEqual({ fuelings: 2, litres: 150, spend: 27000 });
    const loose = searchFuelRecords(ledger, "DEMOBL-LOOSE", "2026-12");
    expect(loose.map((row) => row.id)).toEqual(["l1", "l2"]);
    expect(fuelMonthSummary(loose)).toEqual({ fuelings: 2, litres: 270, spend: 50085 });
    const linked = searchFuelRecords(ledger, "DEMOBL-OPEN", "2026-12");
    expect(linked.map((row) => row.id)).toEqual(["c1", "c2"]);
  });

  it("lets Admin load analytics and refuses Pump Attendant and Transport staff", async () => {
    const { getCurrentUser } = await import("../src/lib/session");
    const store = await import("../src/server/fuel-store");
    const analytics = fuelConsumptionAnalytics(rows, "2026-12");
    vi.mocked(store.fuelAnalytics).mockResolvedValue(analytics);
    const { GET } = await import("../src/app/api/fuel/analytics/route");

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"], { name: "Admin" }));
    const admin = await GET(new Request("http://local/api/fuel/analytics?month=2026-12"));
    expect(admin.status).toBe(200);
    expect(await admin.json()).toMatchObject({ month: "2026-12", dailyAverage: 17.1 });

    for (const role of ["PUMP_ATTENDANT", "TRANSPORT_CLERK"] as const) {
      vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal([role], { name: role }));
      const denied = await GET(new Request("http://local/api/fuel/analytics?month=2026-12"));
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ error: "Only Admin can view fuel consumption analytics." });
    }
  });
});
