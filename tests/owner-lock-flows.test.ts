import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    billOfLading: { findUnique: vi.fn() },
    fieldLoading: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    fieldLoadingTruck: { update: vi.fn(), findMany: vi.fn(async () => []) },
    fieldGatePass: { update: vi.fn(), findUnique: vi.fn() },
    fieldGateTruckChange: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    officeAlert: { create: vi.fn(), updateMany: vi.fn() },
    user: { findMany: vi.fn(async () => []) },
    truck: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    container: { findMany: vi.fn(async () => []) },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
    driver: { create: vi.fn(), update: vi.fn() },
    fuelCompany: { upsert: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(async ({ data }: { data: { name: string } }) => data) },
    fuelRecord: { findMany: vi.fn(async () => []), update: vi.fn(), create: vi.fn(), findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ clearRegisteredTruckAlerts: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { editFieldLoading, requestGateTruckChange } from "../src/server/field-loading";
import { updateTruckRegistry } from "../src/server/transport-store";

const admin = makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" });

const truckA = { id: "t1", registration: "KDA101A", ownerName: "Jane Wanjiku", truckCompany: "BSH Logistics", ownerOther: "BSH Logistics", transporterName: "BSH Logistics", ownerCompany: "OTHER", status: "AVAILABLE", ownerPhone: null, driverId: null };
const truckB = { id: "t2", registration: "KDA202B", ownerName: "Peter Otieno", truckCompany: "Otieno Hauliers", ownerOther: "Otieno Hauliers", transporterName: "Otieno Hauliers", ownerCompany: "OTHER", status: "AVAILABLE" };
const legacyTruck = { id: "t3", registration: "KCG100C", ownerName: null, truckCompany: null, ownerOther: null, transporterName: "Cargoking Express Ltd", ownerCompany: "CARGOKING", status: "AVAILABLE" };

function loadingFixture(ownerName: string) {
  return {
    id: "load1",
    loadedOn: new Date("2026-12-26T12:00:00.000Z"),
    loadedByName: "Hassan Ali",
    notes: "",
    transportCompany: "",
    trucks: "TEMU1 KDA101A",
    gateOutAt: null,
    gatePassId: null,
    bl: { id: "bl1", blNumber: "BL100" },
    gatePass: null,
    lines: [{ id: "line1", containerNumber: "TEMU1", plate: "KDA101A", truckId: "t1", ownerName, ownerPhone: "", source: "REGISTERED", gateOutAt: null }],
  };
}

describe("owner lock server flows", () => {
  beforeEach(() => {
    vi.mocked(prisma.fieldLoadingTruck.update).mockReset().mockResolvedValue({} as never);
    vi.mocked(prisma.fieldLoading.update).mockReset().mockResolvedValue({} as never);
    vi.mocked(prisma.fieldLoading.findUnique).mockReset();
    vi.mocked(prisma.fieldGateTruckChange.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([truckA, truckB, legacyTruck] as never);
    vi.mocked(prisma.truck.findUnique).mockImplementation(async ({ where }: { where: { id?: string; registration?: string } }) => {
      return ([truckA, truckB, legacyTruck].find((truck) => truck.id === where.id || truck.registration === where.registration) || null) as never;
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      if (typeof fn === "function") return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
      return fn;
    });
    vi.mocked(prisma.truck.update).mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...truckA, ...data }) as never);
    vi.mocked(prisma.fuelCompany.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([{ id: "f1", truckOwner: "Jane Wanjiku", truckCompany: "BSH Logistics" }] as never);
    vi.mocked(prisma.fieldLoadingTruck.findMany).mockResolvedValue([{ id: "line1", plate: "KDA101A", ownerName: "BSH Logistics" }] as never);
  });

  it("lets Admin add a driver number when the stored owner is the truck company or a stale name", async () => {
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue(loadingFixture("BSH Logistics") as never);
    await editFieldLoading(admin, {
      loadingId: "load1",
      lineId: "line1",
      loadedOn: "2026-12-26",
      loadedByName: "Hassan Ali",
      truckMode_0: "registered",
      truck_0: "KDA101A",
      truckId_0: "t1",
      owner_0: "SALIM",
      phone_0: "0712555000",
    });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({
      where: { id: "line1" },
      data: expect.objectContaining({ ownerName: "JANE WANJIKU", ownerPhone: "0712555000", truckId: "t1" }),
    });
  });

  it("changes a loading line to another registered truck and uses that truck owner", async () => {
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue(loadingFixture("Jane Wanjiku") as never);
    await editFieldLoading(admin, {
      loadingId: "load1",
      lineId: "line1",
      loadedOn: "2026-12-26",
      loadedByName: "Hassan Ali",
      truckMode_0: "registered",
      truck_0: "KDA202B",
      truckId_0: "t2",
      owner_0: "Jane Wanjiku",
      phone_0: "0712555000",
    });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({
      where: { id: "line1" },
      data: expect.objectContaining({ plate: "KDA202B", truckId: "t2", ownerName: "PETER OTIENO", source: "REGISTERED" }),
    });
  });

  it("changes a registered line to an Other truck and keeps the typed owner", async () => {
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue(loadingFixture("Jane Wanjiku") as never);
    await editFieldLoading(admin, {
      loadingId: "load1",
      lineId: "line1",
      loadedOn: "2026-12-26",
      loadedByName: "Hassan Ali",
      truckMode_0: "other",
      truck_0: "KDT071R",
      owner_0: "Ali Hauliers",
      phone_0: "0712555000",
    });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({
      where: { id: "line1" },
      data: expect.objectContaining({ plate: "KDT 071R", truckId: null, ownerName: "ALI HAULIERS", source: "OTHER" }),
    });
  });

  it("requests a gate truck change onto another registered truck without keeping the old owner", async () => {
    vi.mocked(prisma.fieldGatePass.findUnique).mockResolvedValue({
      id: "pass1",
      reference: "CGP-1",
      loadings: [{ id: "load1", blId: "bl1", gateOutAt: null, trucks: "KDA101A", bl: { blNumber: "BL100" }, lines: [{ id: "line1", containerNumber: "TEMU1", plate: "KDA101A", truckId: "t1", gateOutAt: null }] }],
    } as never);
    vi.mocked(prisma.fieldGateTruckChange.create).mockResolvedValue({ id: "chg1", reason: "Breakdown" } as never);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    await requestGateTruckChange(makePrincipal(["DELIVERY"], { id: "do-1", name: "DO" }), {
      gatePassId: "pass1",
      lineId: "line1",
      truckMode_0: "registered",
      truck_0: "KDA202B",
      truckId_0: "t2",
      owner_0: "Jane Wanjiku",
      reason: "Breakdown",
    });
    expect(prisma.fieldGateTruckChange.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ requestedPlate: "KDA202B", requestedTruckId: "t2", requestedOwnerName: "PETER OTIENO" }),
    });
  });

  it("does not rewrite past records unless Admin asks, and syncs them in the same transaction when asked", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue(truckA as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([truckA] as never);
    await updateTruckRegistry(admin, { id: "t1", ownerName: "Janet Wanjiku", truckCompany: "BSH Logistics", registration: "KDA101A" });
    expect(prisma.fuelRecord.update).not.toHaveBeenCalled();
    expect(prisma.fieldLoadingTruck.update).not.toHaveBeenCalled();

    await updateTruckRegistry(admin, { id: "t1", ownerName: "Janet Wanjiku", truckCompany: "BSH Logistics", registration: "KDA101A", syncHistory: "yes" });
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.fuelRecord.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: expect.objectContaining({ truckOwner: "JANET WANJIKU" }) });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({ where: { id: "line1" }, data: { ownerName: "JANET WANJIKU" } });
  });
});
