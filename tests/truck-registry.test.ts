import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  TWO_NAMES_MESSAGE,
  detectTruckCleanup,
  duplicateTruckMessage,
  fieldOwnerConflictIssue,
  hasTwoNames,
  normalizeTruckPlate,
  truckOwnerFieldsIssue,
  twoNameIssue,
} from "../src/lib/truck-registry";
import { truckChoiceIssue } from "../src/lib/field-loading";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    truck: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    fuelCompany: { upsert: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(async ({ data }: { data: { name: string } }) => data) },
    driver: { create: vi.fn() },
    trip: { count: vi.fn(), updateMany: vi.fn() },
    fuelRecord: { count: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(async () => []) },
    fieldLoadingTruck: { count: vi.fn(), findMany: vi.fn(async () => []), updateMany: vi.fn() },
    truckDelay: { count: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(async (ops: unknown) => typeof ops === "function" ? (ops as (tx: unknown) => Promise<unknown>)({
      truck: { update: (...args: unknown[]) => prisma.truck.update(...args as never) },
      fuelRecord: { findMany: vi.fn(async () => []), update: vi.fn() },
      fieldLoadingTruck: { findMany: vi.fn(async () => []), update: vi.fn() },
      auditLog: { create: vi.fn() },
    }) : ops),
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ clearRegisteredTruckAlerts: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { registerTruck, updateTruckRegistry } from "../src/server/transport-store";
import { deleteCleanupTruck, editCleanupTruck, listTruckCleanup } from "../src/server/truck-cleanup";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk-1", name: "Clerk" });
const admin = makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" });

describe("truck owner names and plates", () => {
  it("requires at least 2 names and keeps Cargoking and Nexus working", () => {
    expect(normalizeTruckPlate("KCG 227W")).toBe("KCG227W");
    expect(normalizeTruckPlate("kcg-227w")).toBe("KCG227W");
    expect(hasTwoNames("SALIM")).toBe(false);
    expect(hasTwoNames("MOODY")).toBe(false);
    expect(hasTwoNames("A B")).toBe(false);
    expect(hasTwoNames("S A")).toBe(false);
    expect(hasTwoNames("SALIM HASSAN")).toBe(true);
    expect(hasTwoNames("RALYNN INVESTMENT")).toBe(true);
    expect(twoNameIssue("SALIM")).toBe(TWO_NAMES_MESSAGE);
    expect(truckOwnerFieldsIssue({ ownerName: "SALIM", ownerCompany: "OTHER", truckCompany: "SALIM HASSAN" })).toBe(TWO_NAMES_MESSAGE);
    expect(truckOwnerFieldsIssue({ ownerName: "SALIM HASSAN", ownerCompany: "OTHER", truckCompany: "SALIM LOGISTICS" })).toBeNull();
    expect(truckOwnerFieldsIssue({ ownerName: "Amina Yusuf", ownerCompany: "CARGOKING", truckCompany: "Cargoking Express Limited" })).toBeNull();
    expect(truckOwnerFieldsIssue({ ownerName: "Nexus Fleet", ownerCompany: "NEXUS", truckCompany: "Nexus" })).toBeNull();
    expect(truckOwnerFieldsIssue({ ownerName: "CARGOKING", ownerCompany: "CARGOKING", truckCompany: "Cargoking Express Limited" })).toBeNull();
    expect(truckChoiceIssue({ mode: "other", plate: "KDT 071R", truckId: "", owner: "SALIM" }, [])).toBe(TWO_NAMES_MESSAGE);
    expect(truckChoiceIssue({ mode: "other", plate: "KDT 071R", truckId: "", owner: "SALIM HASSAN" }, [])).toBeNull();
  });

  it("blocks a second owner for the same normalized plate", () => {
    expect(duplicateTruckMessage("KCG 227W", "Salim Hassan")).toBe("Truck KCG227W is already registered under Salim Hassan. A truck cannot be registered to two owners.");
    expect(fieldOwnerConflictIssue("KDW738F", "TIBA Logistics", [{ plate: "KDW 738F", ownerName: "Hudheifa Ali" }])).toMatch(/Hudheifa Ali/);
    expect(fieldOwnerConflictIssue("KDW738F", "Hudheifa Ali", [{ plate: "KDW738F", ownerName: "Hudheifa Ali" }])).toBeNull();
  });

  it("flags single-word owners, exact and near duplicates, and conflicting owners", () => {
    const items = detectTruckCleanup(
      [
        { id: "t1", registration: "KAA111A", ownerName: "SALIM", truckCompany: "SALIM", ownerCompany: "OTHER", transporterName: "SALIM" },
        { id: "t2", registration: "KCG 227W", ownerName: "Salim Hassan", truckCompany: "Salim Logistics", ownerCompany: "OTHER" },
        { id: "t3", registration: "KCG227W", ownerName: "Other Hauliers", truckCompany: "Other Hauliers", ownerCompany: "OTHER" },
        { id: "t4", registration: "KDA809", ownerName: "Near One Ltd", truckCompany: "Near One Ltd", ownerCompany: "OTHER" },
        { id: "t5", registration: "KDA809N", ownerName: "Near Two Ltd", truckCompany: "Near Two Ltd", ownerCompany: "OTHER" },
        { id: "t6", registration: "KDA311H", ownerName: "Haulage East", truckCompany: "Haulage East", ownerCompany: "OTHER", trailerPlate: "ZB 100A", chassisNumber: "CHASSIS1" },
        { id: "t7", registration: "KDA311HR", ownerName: "Haulage West", truckCompany: "Haulage West", ownerCompany: "OTHER", trailerPlate: "ZB100A", chassisNumber: "CHASSIS1" },
        { id: "t8", registration: "KBX100N", ownerName: "Nexus Fleet", truckCompany: "Nexus", ownerCompany: "NEXUS", transporterName: "Nexus" },
        { id: "t9", registration: "KBB200C", ownerName: "Amina Yusuf", truckCompany: "Cargoking Express Limited", ownerCompany: "CARGOKING", transporterName: "Cargoking Express Ltd" },
      ],
      [
        { plate: "KDW738F", ownerName: "Hudheifa Ali" },
        { plate: "KDW 738F", ownerName: "TIBA Logistics" },
      ],
    );
    expect(items.some((item) => item.kind === "single-name" && item.registration === "KAA111A")).toBe(true);
    expect(items.some((item) => item.kind === "duplicate-plate" && item.registration.replace(/\s+/g, "") === "KCG227W")).toBe(true);
    expect(items.some((item) => item.kind === "near-duplicate" && /KDA809/.test(item.registration))).toBe(true);
    expect(items.some((item) => item.kind === "near-duplicate" && /KDA311H/.test(item.registration))).toBe(true);
    expect(items.some((item) => item.kind === "duplicate-trailer")).toBe(true);
    expect(items.some((item) => item.kind === "duplicate-chassis")).toBe(true);
    expect(items.some((item) => item.kind === "conflicting-owner" && item.registration === "KDW738F")).toBe(true);
    expect(items.some((item) => item.truckId === "t8" && item.kind === "single-name")).toBe(false);
    expect(items.some((item) => item.truckId === "t9" && item.kind === "single-name")).toBe(false);
  });
});

describe("truck registry store", () => {
  beforeEach(() => {
    vi.mocked(prisma.truck.findMany).mockReset();
    vi.mocked(prisma.truck.findUnique).mockReset();
    vi.mocked(prisma.truck.create).mockReset();
    vi.mocked(prisma.truck.update).mockReset();
    vi.mocked(prisma.truck.delete).mockReset();
    vi.mocked(prisma.fuelCompany.upsert).mockReset();
    vi.mocked(prisma.fuelCompany.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.fieldLoadingTruck.findMany).mockReset();
    vi.mocked(prisma.fieldLoadingTruck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.trip.count).mockResolvedValue(0 as never);
    vi.mocked(prisma.fuelRecord.count).mockResolvedValue(0 as never);
    vi.mocked(prisma.fieldLoadingTruck.count).mockResolvedValue(0 as never);
    vi.mocked(prisma.truckDelay.count).mockResolvedValue(0 as never);
  });

  it("rejects a single-word owner and a duplicate plate on register", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([] as never);
    await expect(registerTruck(clerk, { truckNumber: "KCG 227W", ownerName: "SALIM", truckCompany: "Salim Logistics", ownerPhone: "0700000000" })).rejects.toMatchObject({ message: TWO_NAMES_MESSAGE });
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t1", registration: "KCG227W", ownerName: "Salim Hassan", truckCompany: "Salim Logistics", ownerCompany: "OTHER", transporterName: "Salim Logistics" }] as never);
    await expect(registerTruck(clerk, { truckNumber: "kcg 227w", ownerName: "Other Owner", truckCompany: "Other Hauliers", ownerPhone: "0700000000" })).rejects.toMatchObject({
      message: "Truck KCG227W is already registered under Salim Hassan. A truck cannot be registered to two owners.",
    });
    expect(prisma.truck.create).not.toHaveBeenCalled();
  });

  it("blocks a similar new owner unless Admin confirms it is different", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t1", registration: "KAA111A", ownerName: "ABDI HAKIM KRA", truckCompany: "ABDI HAKIM KRA", ownerCompany: "OTHER", transporterName: "ABDI HAKIM KRA" }] as never);
    await expect(registerTruck(clerk, { truckNumber: "KCC100C", ownerName: "ABDI HAKIM KR", truckCompany: "ABDI HAKIM KRA", ownerPhone: "0700000000" })).rejects.toMatchObject({
      message: "A similar name already exists: ABDI HAKIM KRA",
    });
    await expect(registerTruck(clerk, { truckNumber: "KCC100C", ownerName: "ABDI HAKIM KR", truckCompany: "ABDI HAKIM KRA", ownerPhone: "0700000000", confirmSimilar: "1" })).rejects.toMatchObject({
      message: "A similar name already exists: ABDI HAKIM KRA",
    });
    vi.mocked(prisma.truck.create).mockResolvedValue({ id: "new2", registration: "KCC100C" } as never);
    await registerTruck(admin, { truckNumber: "KCC100C", ownerName: "ABDI HAKIM KR", truckCompany: "ABDI HAKIM KRA", ownerPhone: "0700000000", confirmSimilar: "1" });
    expect(prisma.truck.create).toHaveBeenCalled();
  });

  it("registers a valid third-party truck and a Cargoking truck", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.create).mockResolvedValue({ id: "new1", registration: "KCG227W" } as never);
    await registerTruck(clerk, { truckNumber: "KCG 227W", ownerName: "SALIM HASSAN", truckCompany: "SALIM LOGISTICS", ownerPhone: "0700000000" });
    expect(prisma.truck.create).toHaveBeenCalledWith({ data: expect.objectContaining({ registration: "KCG227W", ownerName: "SALIM HASSAN" }) });
    await registerTruck(clerk, { truckNumber: "KBB200C", ownerName: "Amina Yusuf", truckCompany: "Cargoking Express Limited", ownerPhone: "0700000000" });
    expect(prisma.truck.create).toHaveBeenCalledWith({ data: expect.objectContaining({ ownerCompany: "CARGOKING", ownFleet: true }) });
  });

  it("lets Admin edit a cleanup truck and refuses delete when trips are linked", async () => {
    vi.mocked(prisma.truck.findMany).mockResolvedValue([
      { id: "t1", registration: "KAA111A", ownerName: "SALIM", truckCompany: "SALIM", ownerCompany: "OTHER", transporterName: "SALIM", ownerOther: "SALIM", trailerPlate: null, chassisNumber: null },
    ] as never);
    const flagged = await listTruckCleanup();
    expect(flagged.some((item) => item.kind === "single-name")).toBe(true);

    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "t1", registration: "KAA111A", ownerName: "SALIM", truckCompany: "SALIM" } as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t1", registration: "KAA111A", ownerName: "SALIM", truckCompany: "SALIM", ownerCompany: "OTHER" }] as never);
    await expect(editCleanupTruck(admin, { id: "t1", ownerName: "SALIM", truckCompany: "SALIM LOGISTICS" })).rejects.toMatchObject({ message: TWO_NAMES_MESSAGE });
    vi.mocked(prisma.truck.update).mockResolvedValue({ id: "t1", registration: "KAA111A" } as never);
    await editCleanupTruck(admin, { id: "t1", ownerName: "SALIM HASSAN", truckCompany: "SALIM LOGISTICS", registration: "KAA111A" });
    expect(prisma.truck.update).toHaveBeenCalled();

    await expect(editCleanupTruck(clerk, { id: "t1", ownerName: "SALIM HASSAN", truckCompany: "SALIM LOGISTICS" })).rejects.toMatchObject({ status: 403 });

    vi.mocked(prisma.trip.count).mockResolvedValue(2 as never);
    await expect(deleteCleanupTruck(admin, { id: "t1" })).rejects.toMatchObject({ message: expect.stringMatching(/linked to 2 trips/) });
    expect(prisma.truck.delete).not.toHaveBeenCalled();

    vi.mocked(prisma.trip.count).mockResolvedValue(0 as never);
    vi.mocked(prisma.truck.delete).mockResolvedValue({ id: "t1" } as never);
    await deleteCleanupTruck(admin, { id: "t1" });
    expect(prisma.truck.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
  });

  it("blocks an edit that would reuse another truck plate", async () => {
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ id: "t2", registration: "KBB111B", ownerName: "Jane Owner", truckCompany: "BSH Logistics" } as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([
      { id: "t1", registration: "KCG227W", ownerName: "Salim Hassan", truckCompany: "Salim Logistics", ownerCompany: "OTHER" },
      { id: "t2", registration: "KBB111B", ownerName: "Jane Owner", truckCompany: "BSH Logistics", ownerCompany: "OTHER" },
    ] as never);
    await expect(updateTruckRegistry(admin, { id: "t2", ownerName: "Jane Owner", truckCompany: "BSH Logistics", registration: "KCG 227W" })).rejects.toMatchObject({
      message: expect.stringMatching(/already registered under Salim Hassan/),
    });
  });
});
