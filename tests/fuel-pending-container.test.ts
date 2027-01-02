import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  BL_NOT_IN_RECORDS,
  CONTAINER_ALREADY_FUELED,
  CONTAINER_NOT_IN_RECORDS,
  PENDING_CONTAINER_ONLY,
  allowsPendingContainerFuel,
  pendingTruckLockMessage,
} from "../src/lib/fuel-records";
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
import { confirmPendingFuel, createFuelRecord, deleteFuelRecord, updateFuelRecord } from "../src/server/fuel-store";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const admin = makePrincipal(["OWNER"], { id: "admin", name: "Admin" });
const now = new Date("2026-12-26T10:00:00+03:00");
const cargoking = { id: "truck-ck", registration: "KDD281R", ownerName: "Amina Yusuf", truckCompany: "Cargoking Express Limited", ownerCompany: "CARGOKING", transporterName: "Cargoking Express Ltd", status: "AVAILABLE" };
const nexus = { id: "truck-nx", registration: "KBX100N", ownerName: "Nexus Fleet", truckCompany: "Nexus", ownerCompany: "NEXUS", transporterName: "Nexus", status: "AVAILABLE" };
const outside = { id: "truck-out", registration: "KCA904L", ownerName: "Peter Otieno", truckCompany: "BSH Logistics", ownerCompany: "OTHER", transporterName: "BSH Logistics", status: "AVAILABLE" };

const pendingFields = {
  truckId: "truck-ck",
  fuelingDate: "2026-12-26",
  litres: "120",
  approvedBy: "AYG",
  givenBy: "Pump One",
  containerPending: "1",
};

describe("pending container fuel", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 185.5,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(cargoking as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.create).mockReset();
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-pending", createdByName: "Pump One", ...data }) as never);
    vi.mocked(prisma.fuelRecord.update).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "fuel-pending",
      fuelingDate: "2026-12-26",
      truckNumber: "KDD281R",
      truckOwner: "Amina Yusuf",
      truckCompany: "Cargoking Express Limited",
      litres: 120,
      pricePerLitre: 185.5,
      basePumpPricePerLitre: 185.5,
      discountPerLitre: 0,
      totalCost: 22260,
      givenBy: "Pump One",
      approvedBy: "AYG",
      ...data,
    }) as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => vi.mocked(prisma.billOfLading.findMany)() as never,
    ) as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelCompanyDiscount.findFirst).mockResolvedValue(null);
  });

  it("allows pending fuel only for Cargoking and Nexus trucks", () => {
    expect(allowsPendingContainerFuel(cargoking)).toBe(true);
    expect(allowsPendingContainerFuel(nexus)).toBe(true);
    expect(allowsPendingContainerFuel(outside)).toBe(false);
    expect(allowsPendingContainerFuel({ ownerCompany: "OTHER", truckCompany: "Cargoking Express Ltd" })).toBe(true);
  });

  it("saves a pending record for Cargoking and Nexus without a container or BL", async () => {
    const saved = await createFuelRecord(pump, pendingFields, now);
    expect(saved.containerPending).toBe(true);
    expect(saved.containerNumber).toBe("");
    expect(saved.blNumber).toBe("");
    expect(fuelSlipFromRecord(saved).rows.find((row) => row.label === "Container / BL")?.value).toBe("PENDING CONTAINER");

    vi.mocked(prisma.truck.findUnique).mockResolvedValue(nexus as never);
    const nexusSave = await createFuelRecord(pump, { ...pendingFields, truckId: "truck-nx" }, now);
    expect(nexusSave.containerPending).toBe(true);
    expect(prisma.container.findMany).not.toHaveBeenCalled();
  });

  it("rejects pending fuel for an outside truck", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(outside as never);
    await expect(createFuelRecord(pump, { ...pendingFields, truckId: "truck-out" }, now)).rejects.toMatchObject({ message: PENDING_CONTAINER_ONLY, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });

  it("locks the truck for Pump Attendant and Admin with no override", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ truckId: "truck-ck", truckNumber: "KDD281R", fuelingDate: "2026-12-26", litres: 120, containerPending: true }] as never);
    const message = pendingTruckLockMessage("KDD281R", "2026-12-26", 120);
    await expect(createFuelRecord(pump, { ...pendingFields, containerPending: "", containerNumber: "DMOU1000001" }, now)).rejects.toMatchObject({ message, status: 400 });
    await expect(createFuelRecord(admin, { ...pendingFields, containerPending: "", containerNumber: "DMOU1000001", adminOverride: "1" }, now)).rejects.toMatchObject({ message, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });

  it("lets a Pump Attendant confirm a container and refuses edits to other fields", async () => {
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({
      id: "fuel-pending",
      containerPending: true,
      truckNumber: "KDD281R",
      fuelingDate: "2026-12-26",
      litres: 120,
      pricePerLitre: 185.5,
    } as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU1000001", bl: { blNumber: "DEMOBL-WAIT", consignee: { name: "DEMO Northline Commodities" } } }] as never);
    const confirmed = await confirmPendingFuel(pump, "fuel-pending", { cargoType: "CONTAINERIZED", containerNumber: "DMOU1000001", litres: "999", fuelingDate: "2026-01-01", truckNumber: "OTHER", additionalLitres: "0" });
    expect(confirmed.containerPending).toBe(false);
    expect(confirmed.containerNumber).toBe("DMOU1000001");
    expect(confirmed.blNumber).toBe("DEMOBL-WAIT");
    expect(confirmed.consignee).toBe("DEMO Northline Commodities");
    expect(prisma.fuelRecord.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ containerNumber: "DMOU1000001", containerPending: false, blNumber: "DEMOBL-WAIT" }),
    }));
    const updateData = vi.mocked(prisma.fuelRecord.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(updateData.litres).toBe(120);
    expect(updateData.additionalLitres).toBe(0);
    expect(updateData.fuelingDate).toBeUndefined();
    expect(updateData.truckNumber).toBeUndefined();
    expect(updateData.pricePerLitre).toBeUndefined();
    await expect(updateFuelRecord(pump, "fuel-pending", { litres: "10" })).rejects.toMatchObject({ status: 403 });
  });

  it("enforces ERP validation and the duplicate container check when confirming", async () => {
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({ id: "fuel-pending", containerPending: true, truckNumber: "KDD281R", fuelingDate: "2026-12-26" } as never);
    await expect(confirmPendingFuel(pump, "fuel-pending", { cargoType: "CONTAINERIZED", containerNumber: "NOTINERP1", additionalLitres: "0" })).rejects.toMatchObject({ message: CONTAINER_NOT_IN_RECORDS, status: 400 });
    await expect(confirmPendingFuel(pump, "fuel-pending", { cargoType: "LOOSE", blNumber: "NOTINERPBL", additionalLitres: "0" })).rejects.toMatchObject({ message: BL_NOT_IN_RECORDS, status: 400 });

    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU1000001", bl: { blNumber: "DEMOBL-WAIT", consignee: { name: "DEMO Northline Commodities" } } }] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "fuel-old", containerKey: "DMOU1000001", containerPending: false }] as never);
    await expect(confirmPendingFuel(pump, "fuel-pending", { cargoType: "CONTAINERIZED", containerNumber: "DMOU1000001", additionalLitres: "0" })).rejects.toMatchObject({ message: CONTAINER_ALREADY_FUELED, status: 400 });
  });

  it("unlocks the truck after confirm or Admin delete", async () => {
    vi.mocked(prisma.fuelRecord.findUnique).mockResolvedValue({ id: "fuel-pending", containerPending: true, truckNumber: "KDD281R", fuelingDate: "2026-12-26" } as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU1000001", bl: { blNumber: "DEMOBL-WAIT", consignee: { name: "DEMO Northline Commodities" } } }] as never);
    await confirmPendingFuel(pump, "fuel-pending", { cargoType: "CONTAINERIZED", containerNumber: "DMOU1000001", additionalLitres: "0" });

    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU2000001", bl: { blNumber: "DEMOBL-C20", consignee: { name: "DEMO Ridge Plant Co" } } }] as never);
    const next = await createFuelRecord(pump, { truckId: "truck-ck", fuelingDate: "2026-12-26", containerNumber: "DMOU2000001", litres: "80", approvedBy: "AYG" }, now);
    expect(next.containerNumber).toBe("DMOU2000001");

    vi.mocked(prisma.fuelRecord.delete).mockResolvedValue({} as never);
    await deleteFuelRecord(admin, "fuel-pending");
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    const afterDelete = await createFuelRecord(pump, { ...pendingFields }, now);
    expect(afterDelete.containerPending).toBe(true);
  });
});
