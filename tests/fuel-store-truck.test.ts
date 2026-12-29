import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { CONTAINER_ALREADY_FUELED, TRUCK_NOT_REGISTERED, truckFuelDetails } from "../src/lib/fuel-records";
import { fleetOwnerFromCompany } from "../src/lib/transport";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

const registered = {
  id: "truck-1",
  registration: "KDD281R",
  ownerName: "Jane Owner",
  truckCompany: "BSH Logistics",
  status: "AVAILABLE",
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn() },
    truck: { findUnique: vi.fn() },
    container: { findMany: vi.fn(async () => [{ number: "MSCU1234567", bl: { blNumber: "BLMSCU1", consignee: { name: "DEMO Mill" } } }]) },
    fuelRecord: { create: vi.fn(), findMany: vi.fn(async () => []), findUnique: vi.fn(), update: vi.fn() },
    fuelCompanyDiscount: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
  },
}));

import { prisma } from "@/lib/prisma";
import { createFuelRecord, updateFuelRecord } from "../src/server/fuel-store";
import { fuelSlipFromRecord } from "../src/lib/fuel-slip";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const fields = {
  truckId: "",
  truckNumber: "KAA000A",
  fuelingDate: "2026-12-25",
  containerNumber: "MSCU1234567",
  litres: "120",
  approvedBy: "AYG",
  givenBy: "Pump One",
};

describe("shared Transport truck registry", () => {
  it("keeps a truck off the fuel list until owner and company are filled, and maps company names", () => {
    expect(truckFuelDetails({ ownerName: "", truckCompany: "", transporterName: "", status: "AVAILABLE" })).toBeNull();
    expect(truckFuelDetails({ ownerName: "", truckCompany: "BSH Logistics", status: "AVAILABLE" })).toEqual({ owner: "BSH Logistics", company: "BSH Logistics" });
    expect(truckFuelDetails({ ownerName: "Salim", truckCompany: "", transporterName: "Salim", status: "AVAILABLE" })).toEqual({ owner: "Salim", company: "Salim" });
    expect(truckFuelDetails({ ownerName: "Jane Owner", truckCompany: "BSH Logistics", status: "INACTIVE" })).toBeNull();
    expect(truckFuelDetails(registered)).toEqual({ owner: "Jane Owner", company: "BSH Logistics" });
    expect(truckFuelDetails({ ownerCompany: "CARGOKING", status: "AVAILABLE" })).toEqual({ owner: "Cargoking Express Ltd", company: "Cargoking Express Ltd" });
    expect(truckFuelDetails({ ownerOther: "Nexus Fleet", ownerCompany: "NEXUS", status: "AVAILABLE" })).toEqual({ owner: "Nexus Fleet", company: "Nexus Fleet" });
    expect(fleetOwnerFromCompany("Cargoking Express Limited")).toEqual({ ownerCompany: "CARGOKING", ownerOther: null });
    expect(fleetOwnerFromCompany("BSH Logistics")).toEqual({ ownerCompany: "OTHER", ownerOther: "BSH Logistics" });
  });
});

describe("fuel store registered truck rule", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 180,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.truck.findUnique).mockReset();
    vi.mocked(prisma.fuelRecord.create).mockReset();
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => [],
    ) as never);
  });

  it("rejects an unregistered truck with the no-fuel message", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(null);
    await expect(createFuelRecord(pump, fields, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: TRUCK_NOT_REGISTERED, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });

  it("rejects a Transport truck that has neither owner nor company", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ ...registered, ownerName: null, truckCompany: null, transporterName: null } as never);
    await expect(createFuelRecord(pump, { ...fields, truckId: "truck-1" }, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: TRUCK_NOT_REGISTERED, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });

  it("saves the Transport truck owner and company on the fuel record", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(registered as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "fuel-1",
      blNumber: "",
      consignee: "",
      ...data,
    }) as never);
    const saved = await createFuelRecord(pump, { ...fields, truckId: "truck-1", truckNumber: "typed over" }, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.truckNumber).toBe("KDD281R");
    expect(saved.truckOwner).toBe("Jane Owner");
    expect(saved.truckCompany).toBe("BSH Logistics");
    const slip = fuelSlipFromRecord(saved, "Pump One");
    expect(slip.referenceId).toBe("FUEL-fuel-1");
    expect(slip.rows.find((row) => row.label === "Cargo Type")?.value).toBe("Containerized");
    expect(slip.rows.find((row) => row.label === "Container Number")?.value).toBe("MSCU1234567");
    expect(slip.rows.find((row) => row.label === "Truck Number")?.value).toBe("KDD281R");
    expect(prisma.fuelRecord.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ truckId: "truck-1", truckOwner: "Jane Owner", truckCompany: "BSH Logistics" }),
    }));
  });

  it("ignores a posted owner and company and uses the registered truck, including a legacy fleet truck", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({
      id: "truck-legacy",
      registration: "KCG100C",
      ownerName: null,
      truckCompany: null,
      ownerOther: null,
      transporterName: "Cargoking Express Ltd",
      ownerCompany: "CARGOKING",
      status: "AVAILABLE",
    } as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "fuel-legacy",
      blNumber: "",
      consignee: "",
      ...data,
    }) as never);
    const saved = await createFuelRecord(pump, { ...fields, truckId: "truck-legacy", truckOwner: "Someone Else", truckCompany: "Other Co" }, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.truckOwner).toBe("Cargoking Express Ltd");
    expect(saved.truckCompany).toBe("Cargoking Express Ltd");
  });

  it("keeps the registered owner when Admin edits a fuel record with a different posted owner", async () => {
    const admin = makePrincipal(["OWNER"], { id: "admin", name: "Admin" });
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(registered as never);
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({
      id: "fuel-1",
      truckId: "truck-1",
      pricePerLitre: 180,
      givenBy: "Pump One",
      containerPending: false,
      cargoType: "CONTAINERIZED",
    } as never);
    vi.mocked(prisma.fuelRecord.update).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-1", blNumber: "", consignee: "", ...data }) as never);
    const saved = await updateFuelRecord(admin, "fuel-1", {
      ...fields,
      truckId: "truck-1",
      truckOwner: "Someone Else",
      truckCompany: "Other Co",
      givenBy: "Admin",
    });
    expect(saved.truckOwner).toBe("Jane Owner");
    expect(saved.truckCompany).toBe("BSH Logistics");
  });

  it("rejects a Pump Attendant fueling the same container a second time", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(registered as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "fuel-old", containerKey: "MSCU1234567" }] as never);
    await expect(createFuelRecord(pump, { ...fields, truckId: "truck-1" }, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: CONTAINER_ALREADY_FUELED, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });
});
