import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOOSE_ALREADY_FUELED } from "../src/lib/fuel-records";
import { emptyReturnLabel, eirPaymentIssue } from "../src/lib/transport";
import { makePrincipal } from "../src/lib/permissions";
import { fuelLookupQueryRaw } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    epraFuelPrice: { findFirst: vi.fn() },
    truck: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    container: { findMany: vi.fn(async () => []) },
    fuelRecord: { create: vi.fn(), findMany: vi.fn(async () => []) },
    fuelCompanyDiscount: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    billOfLading: { findMany: vi.fn(async () => []), findUnique: vi.fn() },
    trip: { findMany: vi.fn(async () => []), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    tripRate: { findFirst: vi.fn(async () => null) },
    attachment: { findMany: vi.fn(async () => []) },
    tripPaymentBatch: { create: vi.fn() },
    officeAlert: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ warningForTrip: vi.fn(async () => "") }));

import { prisma } from "@/lib/prisma";
import { createFuelRecord } from "../src/server/fuel-store";
import { fuelSlipFromRecord } from "../src/lib/fuel-slip";
import { payTrips, recordTrip } from "../src/server/transport-store";

const pump = makePrincipal(["PUMP_ATTENDANT"], { id: "pump", name: "Pump One" });
const clerk = makePrincipal(["TRANSPORT_CLERK"], { name: "Clerk" });
const accounts = makePrincipal(["ACCOUNTANT"], { grants: ["transport.pay"], name: "Accounts" });
const truck = { id: "truck-1", registration: "KDD281R", ownerName: "Jane Owner", truckCompany: "BSH Logistics", status: "AVAILABLE", driverId: null, trips: [] };
const now = new Date("2026-12-25T10:00:00+03:00");

const looseFuel = {
  truckId: "truck-1",
  truckNumber: "KDD281R",
  fuelingDate: "2026-12-25",
  cargoType: "LOOSE",
  blNumber: "LOOSEBL100",
  loadNote: "HRC coils",
  litres: "180",
  approvedBy: "AYG",
  givenBy: "Pump One",
};

describe("loose cargo fuel and trips", () => {
  beforeEach(() => {
    vi.mocked(prisma.epraFuelPrice.findFirst).mockResolvedValue({
      pricePerLitre: 180,
      cycleStart: "2026-12-15",
      confirmedAt: new Date("2026-12-15T09:00:00.000Z"),
      updatedByName: "Admin",
    } as never);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(truck as never);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue(truck as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.create).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "fuel-loose", consignee: "", ...data }) as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([{ id: "bl-loose", blNumber: "LOOSEBL100", cargoType: "LOOSE", consignee: { name: "DEMO Mill" }, trips: [], containers: [] }] as never);
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => vi.mocked(prisma.container.findMany)() as never,
      async () => vi.mocked(prisma.billOfLading.findMany)() as never,
    ) as never);
    vi.mocked(prisma.trip.create).mockResolvedValue({ id: "trip-loose" } as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.tripRate.findFirst).mockResolvedValue({ amount: 145000 } as never);
    vi.mocked(prisma.attachment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.tripPaymentBatch.create).mockReset();
    vi.mocked(prisma.tripPaymentBatch.create).mockResolvedValue({ id: "batch-loose" } as never);
    vi.mocked(prisma.trip.update).mockResolvedValue({} as never);
  });

  it("records a Loose Cargo fuel entry with a BL and load note and no container", async () => {
    const saved = await createFuelRecord(pump, looseFuel, now);
    expect(saved.cargoType).toBe("LOOSE");
    expect(saved.blNumber).toBe("LOOSEBL100");
    expect(saved.loadNote).toBe("HRC coils");
    expect(saved.containerNumber).toBe("");
    const slip = fuelSlipFromRecord(saved, "Pump One");
    expect(slip.rows.find((row) => row.label === "Cargo Type")?.value).toBe("Loose Cargo");
    expect(slip.rows.find((row) => row.label === "BL Number")?.value).toBe("LOOSEBL100");
    expect(slip.rows.find((row) => row.label === "Load Note")?.value).toBe("HRC coils");
    expect(slip.rows.find((row) => row.label === "Recorded By")?.value).toBe("Pump One");
    expect(prisma.fuelRecord.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cargoType: "LOOSE", blNumber: "LOOSEBL100", loadNote: "HRC coils", containerNumber: "" }),
    }));
  });

  it("allows a second truck on the same Loose Cargo BL and blocks the same truck, BL, and date", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "fuel-old", truckNumber: "KAA999Z", blNumber: "LOOSEBL100" }] as never);
    await expect(createFuelRecord(pump, looseFuel, now)).resolves.toMatchObject({ cargoType: "LOOSE" });

    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "fuel-old", truckNumber: "KDD281R", blNumber: "LOOSEBL100" }] as never);
    await expect(createFuelRecord(pump, looseFuel, now)).rejects.toMatchObject({ message: LOOSE_ALREADY_FUELED, status: 400 });
  });

  it("records a Loose Cargo trip only after the pump fuel for that truck and BL is applied", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{
      cargoType: "LOOSE",
      truckNumber: "KDD281R",
      blNumber: "LOOSEBL100",
      litres: 180,
      pricePerLitre: 180,
      totalCost: 32400,
      fuelingDate: "2026-12-25",
    }] as never);
    await expect(recordTrip(clerk, {
      cargoType: "LOOSE",
      loadingDate: "2026-12-25",
      blNumber: "LOOSEBL100",
      loadNote: "HRC coils",
      truck: "KDD281R",
      destination: "Nairobi",
      baseRate: "145000",
      fuelPaid: "no",
      driverMileage: "no",
    })).rejects.toMatchObject({ status: 400 });

    await recordTrip(clerk, {
      cargoType: "LOOSE",
      loadingDate: "2026-12-25",
      blNumber: "LOOSEBL100",
      loadNote: "HRC coils",
      truck: "KDD281R",
      destination: "Nairobi",
      baseRate: "145000",
      fuelPaid: "yes",
      fuelLitres: "180",
      fuelPrice: "180",
      fuelReceipt: "PUMP",
      driverMileage: "no",
    });
    expect(prisma.trip.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ cargoType: "LOOSE", blId: "bl-loose", loadNote: "HRC coils", fuelPaid: true }),
    }));
  });

  it("pays a Loose Cargo trip without an EIR once pump fuel is on the trip", async () => {
    expect(eirPaymentIssue({ cargoType: "LOOSE", containerId: null, hasEir: false })).toBeNull();
    expect(emptyReturnLabel({ cargoType: "LOOSE", containerId: null, eirAttached: false })).toBe("N/A (Loose Cargo)");
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{
      cargoType: "LOOSE",
      truckNumber: "KDD281R",
      blNumber: "LOOSEBL100",
      litres: 180,
      pricePerLitre: 180,
      totalCost: 32400,
      fuelingDate: "2026-12-25",
    }] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{
      id: "trip-loose",
      blId: "bl-loose",
      cargoType: "LOOSE",
      containerId: null,
      fuelPaid: true,
      fuelLitres: 180,
      fuelPrice: 180,
      fuelTotal: 32400,
      baseRate: 145000,
      extraTransport: 0,
      netOwed: 112600,
      payments: [],
      container: null,
      truck: { registration: "KDD281R" },
      bl: { blNumber: "LOOSEBL100" },
    }] as never);
    await payTrips(accounts, ["trip-loose"], { paidOn: "2026-12-25", mode: "ONLINE", amount: "112600", confirmation: "Paid via M-Pesa" });
    expect(prisma.tripPaymentBatch.create).toHaveBeenCalled();
  });

  it("blocks Loose Cargo payment until the pump fuel is applied", async () => {
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{
      cargoType: "LOOSE",
      truckNumber: "KDD281R",
      blNumber: "LOOSEBL100",
      litres: 180,
      pricePerLitre: 180,
      totalCost: 32400,
      fuelingDate: "2026-12-25",
    }] as never);
    vi.mocked(prisma.trip.findMany).mockResolvedValue([{
      id: "trip-loose",
      blId: "bl-loose",
      cargoType: "LOOSE",
      containerId: null,
      fuelPaid: false,
      fuelLitres: null,
      fuelPrice: null,
      fuelTotal: 0,
      baseRate: 145000,
      extraTransport: 0,
      payments: [],
      container: null,
      truck: { registration: "KDD281R" },
      bl: { blNumber: "LOOSEBL100" },
    }] as never);
    await expect(payTrips(accounts, ["trip-loose"], { paidOn: "2026-12-25", mode: "ONLINE", amount: "145000", confirmation: "Paid via M-Pesa" })).rejects.toMatchObject({ status: 400 });
    expect(prisma.tripPaymentBatch.create).not.toHaveBeenCalled();
  });
});
