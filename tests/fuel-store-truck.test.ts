import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { TRUCK_NOT_REGISTERED } from "../src/lib/fuel-records";

const registered = {
  id: "truck-1",
  truckNumber: "KDD 281R",
  truckOwner: "Jane Owner",
  truckCompany: "BSH Logistics",
  active: true,
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    epraFuelPrice: { findFirst: vi.fn() },
    registeredTruck: { findUnique: vi.fn() },
    container: { findMany: vi.fn(async () => []) },
    fuelRecord: { create: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { createFuelRecord } from "../src/server/fuel-store";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const fields = {
  registeredTruckId: "",
  truckNumber: "KAA 000A",
  fuelingDate: "2026-12-25",
  containerNumber: "MSCU1234567",
  litres: "120",
  approvedBy: "AYG",
  givenBy: "Pump One",
};

describe("fuel store registered truck rule", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 180,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.registeredTruck.findUnique).mockReset();
    vi.mocked(prisma.fuelRecord.create).mockReset();
  });

  it("rejects an unregistered truck with the no-fuel message", async () => {
    vi.mocked(prisma.registeredTruck.findUnique).mockResolvedValue(null);
    await expect(createFuelRecord(pump, fields, new Date("2026-12-25T10:00:00+03:00"))).rejects.toMatchObject({ message: TRUCK_NOT_REGISTERED, status: 400 });
    expect(prisma.fuelRecord.create).not.toHaveBeenCalled();
  });

  it("saves the registered truck owner and company on the fuel record", async () => {
    vi.mocked(prisma.registeredTruck.findUnique).mockResolvedValue(registered as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "fuel-1",
      blNumber: "",
      consignee: "",
      ...data,
    }) as never);
    const saved = await createFuelRecord(pump, { ...fields, registeredTruckId: "truck-1", truckNumber: "typed over" }, new Date("2026-12-25T10:00:00+03:00"));
    expect(saved.truckNumber).toBe("KDD 281R");
    expect(saved.truckOwner).toBe("Jane Owner");
    expect(saved.truckCompany).toBe("BSH Logistics");
    expect(prisma.fuelRecord.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ registeredTruckId: "truck-1", truckOwner: "Jane Owner", truckCompany: "BSH Logistics" }),
    }));
  });
});
