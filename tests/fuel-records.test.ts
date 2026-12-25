import { describe, expect, it, vi } from "vitest";
import { makePrincipal, canCreateFuelRecord, canManageFuelRecords, canSeeFuelRecords, fuelOnlyPathAllowed, isFuelOnlyUser, officeLinks } from "../src/lib/permissions";
import {
  EPRA_PRICE_EXPIRED,
  TRUCK_NOT_REGISTERED,
  epraCycleStart,
  epraPriceActive,
  fuelMonthLabel,
  fuelPaidByContainer,
  fuelPaidLabel,
  groupFuelByCompany,
  priorFuelWarning,
  recordsInMonth,
  type FuelRecordView,
} from "../src/lib/fuel-records";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/fuel-store", () => ({
  createFuelRecord: vi.fn(),
  updateFuelRecord: vi.fn(),
  deleteFuelRecord: vi.fn(),
  fuelDeskData: vi.fn(async () => ({ records: [] })),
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
  blNumber: "",
  consignee: "",
  litres: patch.litres ?? 300,
  pricePerLitre: 180,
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
    expect(officeLinks(pump).map((link) => link.href)).toEqual(["/transport/fuel"]);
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

    vi.mocked(store.createFuelRecord).mockResolvedValueOnce(sample({ truckNumber: "KDD 281R", truckOwner: "Jane Owner", truckCompany: "BSH Logistics" }));
    const saved = await POST(new Request("http://local/api/fuel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ registeredTruckId: "truck-1", litres: "120" }),
    }));
    expect(saved.status).toBe(200);
    const body = await saved.json() as { record: { truckOwner: string; truckCompany: string } };
    expect(body.record.truckOwner).toBe("Jane Owner");
    expect(body.record.truckCompany).toBe("BSH Logistics");
    expect(groupFuelByCompany([sample({ truckCompany: body.record.truckCompany, litres: 120, totalCost: 21600 })])[0]).toMatchObject({ company: "BSH Logistics", litres: 120 });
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
    expect(priorFuelWarning([{ fuelingDate: "2026-12-20", litres: 300 }])).toMatch(/20\/12\/2026/);
    expect(priorFuelWarning([{ fuelingDate: "2026-12-20", litres: 300 }])).toMatch(/300 L/);
  });
});
