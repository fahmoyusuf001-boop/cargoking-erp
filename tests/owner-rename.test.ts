import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  combineTargetName,
  groupFlaggedOwnerCompanies,
  rewriteTruckOwnerCompany,
} from "../src/lib/owner-rename";
import { TWO_NAMES_MESSAGE, truckOwnerFieldsIssue } from "../src/lib/truck-registry";
import { groupTruckOwners } from "../src/lib/transport";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    truck: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    fuelCompany: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), create: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), createMany: vi.fn() },
    fuelRecord: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    fieldLoadingTruck: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    fieldLoading: { findMany: vi.fn(), update: vi.fn() },
    fieldGateTruckChange: { findMany: vi.fn(), update: vi.fn() },
    tripDeleteRequest: { findMany: vi.fn(), update: vi.fn() },
    trip: { findMany: vi.fn(), update: vi.fn() },
    tripTruckChange: { findMany: vi.fn(), update: vi.fn() },
    fuelCompanyDiscount: { findMany: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    driver: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/field-check", () => ({ clearRegisteredTruckAlerts: vi.fn() }));
vi.mock("@/server/fuel-store", () => ({ resetFuelCompaniesMemo: vi.fn(), rememberFuelCompany: vi.fn(async (name: string) => name) }));

import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { registerTruck } from "../src/server/transport-store";
import { listOwnerCompanyCleanup, renameOwnerCompany } from "../src/server/truck-cleanup";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk-1", name: "Clerk" });
const admin = makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" });

const ameyTrucks = [
  { id: "t1", registration: "KAA111A", ownerName: "AMEY AHEMD", truckCompany: "AMEY", ownerOther: "AMEY", transporterName: "AMEY", ownerCompany: "OTHER" },
  { id: "t2", registration: "KAA111B", ownerName: "AMEY", truckCompany: "AMEY", ownerOther: "AMEY", transporterName: "AMEY", ownerCompany: "OTHER" },
  { id: "t3", registration: "KBB200C", ownerName: "Jane Wanjiku", truckCompany: "BSH Logistics", ownerOther: "BSH Logistics", transporterName: "BSH Logistics", ownerCompany: "OTHER" },
];

function mockRenameStore(trucks = ameyTrucks) {
  const state = {
    trucks: trucks.map((truck) => ({ ...truck })),
    companies: [{ id: "c1", name: "AMEY" }, { id: "c2", name: "BSH Logistics" }, { id: "c3", name: "Cargoking Express Limited" }],
    fuel: [
      { id: "f1", truckId: "t1", truckOwner: "AMEY AHEMD", truckCompany: "AMEY" },
      { id: "f2", truckId: "t2", truckOwner: "AMEY", truckCompany: "AMEY" },
    ],
    fieldLoads: [{ id: "fl1", truckId: "t1", ownerName: "AMEY", plate: "KAA111A" }],
    loadings: [{ id: "load1", transportCompany: "AMEY" }],
    discounts: [{ id: "d1", companyName: "AMEY" }],
  };

  vi.mocked(prisma.truck.findMany).mockImplementation(async () => state.trucks as never);
  vi.mocked(prisma.truck.findUnique).mockImplementation(async ({ where }: { where: { id: string } }) => (state.trucks.find((row) => row.id === where.id) || null) as never);
  vi.mocked(prisma.truck.update).mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
    const truck = state.trucks.find((row) => row.id === where.id);
    if (truck) Object.assign(truck, data);
    return truck as never;
  });
  vi.mocked(prisma.fuelCompany.findMany).mockImplementation(async () => state.companies as never);
  vi.mocked(prisma.fuelCompany.findUnique).mockImplementation(async ({ where }: { where: { name: string } }) => (state.companies.find((row) => row.name === where.name) || null) as never);
  vi.mocked(prisma.fuelCompany.create).mockImplementation(async ({ data }: { data: { name: string } }) => {
    const row = { id: `c-${data.name}`, name: data.name };
    state.companies.push(row);
    return row as never;
  });
  vi.mocked(prisma.auditLog.create).mockResolvedValue({ id: "audit-1" } as never);
  vi.mocked(prisma.fuelCompany.upsert).mockImplementation(async ({ where, create }: { where: { name: string }; create: { name: string } }) => {
    if (!state.companies.some((row) => row.name === where.name)) state.companies.push({ id: `c-${where.name}`, name: create.name });
    return { id: "c-new", name: where.name } as never;
  });
  vi.mocked(prisma.fuelCompany.delete).mockImplementation(async ({ where }: { where: { id: string } }) => {
    state.companies = state.companies.filter((row) => row.id !== where.id);
    return { id: where.id } as never;
  });
  vi.mocked(prisma.fuelRecord.findMany).mockImplementation(async () => state.fuel as never);
  vi.mocked(prisma.fuelRecord.updateMany).mockImplementation(async ({ where, data }: { where: { truckId: string }; data: Record<string, string> }) => {
    for (const row of state.fuel) if (row.truckId === where.truckId) Object.assign(row, data);
    return { count: 1 } as never;
  });
  vi.mocked(prisma.fuelRecord.update).mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, string> }) => {
    const row = state.fuel.find((item) => item.id === where.id);
    if (row) Object.assign(row, data);
    return row as never;
  });
  vi.mocked(prisma.fieldLoadingTruck.findMany).mockImplementation(async () => state.fieldLoads as never);
  vi.mocked(prisma.fieldLoadingTruck.updateMany).mockImplementation(async ({ where, data }: { where: { truckId: string }; data: { ownerName: string } }) => {
    for (const row of state.fieldLoads) if (row.truckId === where.truckId) row.ownerName = data.ownerName;
    return { count: 1 } as never;
  });
  vi.mocked(prisma.fieldLoadingTruck.update).mockImplementation(async ({ where, data }: { where: { id: string }; data: { ownerName: string } }) => {
    const row = state.fieldLoads.find((item) => item.id === where.id);
    if (row) row.ownerName = data.ownerName;
    return row as never;
  });
  vi.mocked(prisma.fieldLoading.findMany).mockImplementation(async () => state.loadings as never);
  vi.mocked(prisma.fieldLoading.update).mockImplementation(async ({ where, data }: { where: { id: string }; data: { transportCompany: string } }) => {
    const row = state.loadings.find((item) => item.id === where.id);
    if (row) row.transportCompany = data.transportCompany;
    return row as never;
  });
  vi.mocked(prisma.fieldGateTruckChange.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.tripDeleteRequest.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.trip.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.tripTruckChange.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.fuelCompanyDiscount.findMany).mockImplementation(async () => state.discounts as never);
  vi.mocked(prisma.fuelCompanyDiscount.update).mockImplementation(async ({ where, data }: { where: { id: string }; data: { companyName: string } }) => {
    const row = state.discounts.find((item) => item.id === where.id);
    if (row) row.companyName = data.companyName;
    return row as never;
  });
  vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
    if (typeof fn === "function") return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
    return fn;
  });
  return state;
}

describe("owner/company cleanup grouping", () => {
  it("groups flagged one-word names into one row per owner/company", () => {
    const groups = groupFlaggedOwnerCompanies(ameyTrucks);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: "AMEY", truckCount: 2, usedAsOwner: true, usedAsCompany: true });
  });

  it("keeps Cargoking and Nexus off the grouped cleanup list", () => {
    const groups = groupFlaggedOwnerCompanies([
      { id: "n1", registration: "KBX100N", ownerName: "Nexus Fleet", truckCompany: "Nexus", ownerCompany: "NEXUS", transporterName: "Nexus" },
      { id: "c1", registration: "KBB200C", ownerName: "CARGOKING", truckCompany: "Cargoking Express Limited", ownerCompany: "CARGOKING", transporterName: "Cargoking Express Ltd" },
    ]);
    expect(groups).toEqual([]);
  });

  it("renames a company without overwriting a distinct valid owner", () => {
    const patch = rewriteTruckOwnerCompany(ameyTrucks[0], "AMEY", { ownerName: "Amey Ahmed", companyName: "Amey Ahmed" });
    expect(patch).toMatchObject({ ownerName: "AMEY AHEMD", truckCompany: "AMEY AHMED", transporterName: "AMEY AHMED" });
  });

  it("warns when the new name matches another existing owner/company", () => {
    expect(combineTargetName({ ownerName: "BSH Logistics", companyName: "BSH Logistics" }, "AMEY", ["AMEY", "BSH Logistics"])).toBe("BSH Logistics");
    expect(combineTargetName({ ownerName: "Amey Ahmed", companyName: "Amey Ahmed" }, "AMEY", ["AMEY", "BSH Logistics"])).toBeNull();
  });
});

describe("bulk owner/company rename", () => {
  beforeEach(() => {
    vi.mocked(writeAudit).mockReset();
    vi.mocked(prisma.auditLog.create).mockClear();
    mockRenameStore();
  });

  it("lists one grouped cleanup row and refuses a clerk", async () => {
    const listed = await listOwnerCompanyCleanup();
    expect(listed.groups).toHaveLength(1);
    expect(listed.groups[0].truckCount).toBe(2);
    await expect(renameOwnerCompany(clerk, { fromName: "AMEY", newName: "Amey Ahmed", confirmSimilar: "1" })).rejects.toMatchObject({ status: 403 });
  });

  it("renames every AMEY truck, fuel record, field load, and company in one action", async () => {
    const state = mockRenameStore();
    const result = await renameOwnerCompany(admin, { fromName: "AMEY", newName: "Amey Ahmed", confirmSimilar: "1" });
    expect(result.trucks).toBe(2);
    expect(state.trucks[0]).toMatchObject({ ownerName: "AMEY AHEMD", truckCompany: "AMEY AHMED", transporterName: "AMEY AHMED" });
    expect(state.trucks[1]).toMatchObject({ ownerName: "AMEY AHMED", truckCompany: "AMEY AHMED" });
    expect(state.trucks[2]).toMatchObject({ ownerName: "Jane Wanjiku", truckCompany: "BSH Logistics" });
    expect(state.fuel[0]).toMatchObject({ truckOwner: "AMEY AHEMD", truckCompany: "AMEY AHMED" });
    expect(state.fuel[1]).toMatchObject({ truckOwner: "AMEY AHMED", truckCompany: "AMEY AHMED" });
    expect(state.fieldLoads[0].ownerName).toBe("AMEY AHMED");
    expect(state.loadings[0].transportCompany).toBe("AMEY AHMED");
    expect(state.discounts[0].companyName).toBe("AMEY AHMED");
    expect(state.companies.some((row) => row.name === "AMEY AHMED")).toBe(true);
    expect(state.companies.some((row) => row.name === "AMEY")).toBe(false);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "OwnerRename", summary: expect.stringMatching(/Renamed owner\/company AMEY to AMEY AHMED on 2 trucks/) }) }));
    expect(groupTruckOwners(state.trucks).some((group) => group.label === "AMEY AHMED" && group.trucks.length === 2)).toBe(true);
  });

  it("requires confirmation before combining with an existing company", async () => {
    await expect(renameOwnerCompany(admin, { fromName: "AMEY", newName: "BSH Logistics" })).rejects.toMatchObject({
      message: expect.stringMatching(/already exists/),
    });
    const state = mockRenameStore();
    await renameOwnerCompany(admin, { fromName: "AMEY", existingCompany: "BSH Logistics", confirmCombine: "1" });
    expect(state.trucks[0].truckCompany).toBe("BSH LOGISTICS");
    expect(state.trucks[0].ownerName).toBe("AMEY AHEMD");
    expect(state.trucks[1].ownerName).toBe("BSH LOGISTICS");
  });

  it("keeps the two-name rule and lets a new truck register under the renamed owner", async () => {
    await expect(renameOwnerCompany(admin, { fromName: "AMEY", newName: "AMEY" })).rejects.toMatchObject({
      message: expect.stringMatching(/different full name|at least 2 names/),
    });
    await expect(renameOwnerCompany(admin, { fromName: "AMEY", newName: "SALIM" })).rejects.toMatchObject({ message: TWO_NAMES_MESSAGE });
    const state = mockRenameStore();
    await renameOwnerCompany(admin, { fromName: "AMEY", newName: "Amey Ahmed", confirmSimilar: "1" });
    vi.mocked(prisma.truck.findMany).mockResolvedValue(state.trucks as never);
    vi.mocked(prisma.truck.create).mockResolvedValue({ id: "new1", registration: "KCC300D" } as never);
    vi.mocked(prisma.fuelCompany.upsert).mockResolvedValue({} as never);
    await registerTruck(clerk, { truckNumber: "KCC 300D", ownerName: "Amey Ahmed", truckCompany: "Amey Ahmed", ownerPhone: "0700000000" });
    expect(prisma.truck.create).toHaveBeenCalledWith({ data: expect.objectContaining({ ownerName: "AMEY AHMED", truckCompany: "AMEY AHMED" }) });
    expect(truckOwnerFieldsIssue({ ownerName: "AMEY", ownerCompany: "OTHER", truckCompany: "AMEY" })).toBe(TWO_NAMES_MESSAGE);
    expect(truckOwnerFieldsIssue({ ownerName: "CARGOKING", ownerCompany: "CARGOKING", truckCompany: "Cargoking Express Limited" })).toBeNull();
  });

  it("aligns a linked fuel record that names a different owner and keeps the previous values for undo", async () => {
    const state = mockRenameStore();
    state.fuel.push({ id: "f3", truckId: "t2", truckOwner: "Other Hauliers", truckCompany: "AMEY" });
    await renameOwnerCompany(admin, { fromName: "AMEY", newName: "Amey Ahmed", confirmSimilar: "1" });
    expect(state.fuel.find((row) => row.id === "f3")).toMatchObject({ truckOwner: "AMEY AHMED", truckCompany: "AMEY AHMED" });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entity: "OwnerRename",
        before: expect.objectContaining({
          snapshot: expect.objectContaining({
            fuel: expect.arrayContaining([
              expect.objectContaining({ id: "f3", before: { truckOwner: "Other Hauliers", truckCompany: "AMEY" } }),
            ]),
          }),
        }),
      }),
    }));
  });
});
