import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { BL_NOT_IN_RECORDS, CONTAINER_ALREADY_FUELED, CONTAINER_NOT_IN_RECORDS } from "../src/lib/fuel-records";
import { fuelSlipFromRecord } from "../src/lib/fuel-slip";
import { searchFuelRecords } from "../src/lib/fuel-records";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn() },
    truck: { findUnique: vi.fn(), findFirst: vi.fn(async () => null) },
    container: { findMany: vi.fn(async () => []) },
    billOfLading: { findMany: vi.fn(async () => []) },
    fuelRecord: { create: vi.fn(), findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    fuelCompanyDiscount: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
  },
}));

import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { createFuelRecord, lookupFuelContext, lookupLooseFuel } from "../src/server/fuel-store";
import { POST } from "../src/app/api/fuel/route";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const admin = makePrincipal(["OWNER"], { id: "admin", name: "Admin" });
const now = new Date("2026-12-25T10:00:00+03:00");
const truck = { id: "truck-1", registration: "KDD281R", ownerName: "Jane Owner", truckCompany: "BSH Logistics", status: "AVAILABLE" };
const containerFields = {
  truckId: "truck-1",
  fuelingDate: "2026-12-25",
  containerNumber: "MSCU1234567",
  litres: "120",
  approvedBy: "AYG",
  givenBy: "Pump One",
};
const looseFields = {
  truckId: "truck-1",
  fuelingDate: "2026-12-25",
  cargoType: "LOOSE",
  blNumber: "LOOSEBL100",
  loadNote: "HRC coils",
  litres: "180",
  approvedBy: "AYG",
  givenBy: "Pump One",
};

describe("fuel ERP record checks", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 185.5,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(truck as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.create).mockReset();
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-erp", ...data }) as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => vi.mocked(prisma.billOfLading.findMany)() as never,
    ) as never);
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue(null);
  });

  it("blocks a Pump Attendant when the container is not in ERP records", async () => {
    await expect(createFuelRecord(pump, containerFields, now)).rejects.toMatchObject({ message: CONTAINER_NOT_IN_RECORDS, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
    vi.mocked(getCurrentUser).mockResolvedValue(pump);
    const blocked = await POST(new Request("http://local/api/fuel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(containerFields) }));
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: CONTAINER_NOT_IN_RECORDS });
  });

  it("blocks a Pump Attendant when the Loose Cargo BL is not in ERP records", async () => {
    await expect(createFuelRecord(pump, looseFields, now)).rejects.toMatchObject({ message: BL_NOT_IN_RECORDS, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
    vi.mocked(getCurrentUser).mockResolvedValue(pump);
    const blocked = await POST(new Request("http://local/api/fuel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(looseFields) }));
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toEqual({ error: BL_NOT_IN_RECORDS });
  });

  it("saves a Pump Attendant fueling when the container or Loose Cargo BL is in ERP records", async () => {
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }] as never);
    const saved = await createFuelRecord(pump, containerFields, now);
    expect(saved.blNumber).toBe("BLMSCU1");
    expect(saved.consignee).toBe("DEMO Mill");
    const lookedUp = await lookupFuelContext("MSCU1234567", "KDD281R");
    expect(lookedUp).toMatchObject({ found: true, blNumber: "BLMSCU1", consignee: "DEMO Mill", missing: "" });

    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([{ blNumber: "LOOSEBL100", cargoType: "LOOSE", consignee: { name: "DEMO Harbour Mills" } }] as never);
    const loose = await createFuelRecord(pump, looseFields, now);
    expect(loose.blNumber).toBe("LOOSEBL100");
    expect(loose.consignee).toBe("DEMO Harbour Mills");
    const looseLookup = await lookupLooseFuel({ blNumber: "LOOSEBL100", truckNumber: "KDD281R", fuelingDate: "2026-12-25" });
    expect(looseLookup).toMatchObject({ found: true, blNumber: "LOOSEBL100", consignee: "DEMO Harbour Mills", missing: "" });
  });

  it("blocks Admin without an override and saves when Admin explicitly overrides", async () => {
    await expect(createFuelRecord(admin, containerFields, now)).rejects.toMatchObject({ message: CONTAINER_NOT_IN_RECORDS, status: 400 });
    await expect(createFuelRecord(admin, looseFields, now)).rejects.toMatchObject({ message: BL_NOT_IN_RECORDS, status: 400 });
    const containerSave = await createFuelRecord(admin, { ...containerFields, adminOverride: "1" }, now);
    expect(containerSave.containerNumber).toBe("MSCU1234567");
    const looseSave = await createFuelRecord(admin, { ...looseFields, adminOverride: "true" }, now);
    expect(looseSave.blNumber).toBe("LOOSEBL100");
    expect(prisma.fuelRecord.create).toHaveBeenCalledTimes(2);
  });

  it("still blocks a second fueling of a container that is in ERP records", async () => {
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "fuel-old", containerKey: "MSCU1234567" }] as never);
    await expect(createFuelRecord(pump, containerFields, now)).rejects.toMatchObject({ message: CONTAINER_ALREADY_FUELED, status: 400 });
  });

  it("keeps an older N/A fuel row searchable and able to open a Fuel Slip", () => {
    const old = {
      id: "fuel-old-na",
      fuelingDate: "2026-11-02",
      truckNumber: "KCA904L",
      truckOwner: "Peter Otieno",
      truckCompany: "BSH Logistics",
      containerNumber: "N/A",
      containerKey: "N/A",
      cargoType: "CONTAINERIZED" as const,
      loadNote: "",
      blNumber: "",
      consignee: "",
      litres: 40,
      pricePerLitre: 180,
      basePumpPricePerLitre: 180,
      discountPerLitre: 0,
      totalCost: 7200,
      givenBy: "Pump",
      approvedBy: "AYG",
    };
    expect(searchFuelRecords([old], "N/A", "2026-12").map((row) => row.id)).toEqual(["fuel-old-na"]);
    expect(fuelSlipFromRecord(old).rows.find((row) => row.label === "Container Number")?.value).toBe("N/A");
  });
});
