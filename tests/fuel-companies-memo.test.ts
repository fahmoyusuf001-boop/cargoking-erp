import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    fuelCompany: { count: vi.fn(), createMany: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    truck: { findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { ensureFuelCompanies, resetFuelCompaniesMemo } from "../src/server/fuel-store";

describe("ensureFuelCompanies memoization", () => {
  beforeEach(() => {
    resetFuelCompaniesMemo();
    vi.mocked(prisma.fuelCompany.count).mockReset().mockResolvedValue(2);
    vi.mocked(prisma.fuelCompany.findMany).mockReset().mockResolvedValue([{ name: "Cargoking Express Limited" }, { name: "BSH Logistics" }] as never);
    vi.mocked(prisma.fuelCompany.createMany).mockReset().mockResolvedValue({ count: 0 });
    vi.mocked(prisma.fuelCompany.deleteMany).mockReset().mockResolvedValue({ count: 0 });
    vi.mocked(prisma.fuelCompany.upsert).mockReset();
    vi.mocked(prisma.truck.findMany).mockReset().mockResolvedValue([
      { ownerName: "Jane Owner", truckCompany: "BSH Logistics", transporterName: "", ownerOther: "" },
    ] as never);
  });

  it("scans trucks and seeds companies once per process, not on every call", async () => {
    await ensureFuelCompanies();
    await ensureFuelCompanies();
    await ensureFuelCompanies();
    expect(prisma.fuelCompany.count).toHaveBeenCalledTimes(1);
    expect(prisma.truck.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.fuelCompany.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.fuelCompany.upsert).not.toHaveBeenCalled();
  });

  it("does not seed or keep an unused one-word company name", async () => {
    vi.mocked(prisma.fuelCompany.findMany).mockResolvedValue([{ name: "AMEY" }, { name: "Amey Ahmed" }] as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([
      { ownerName: "AMEY", truckCompany: "AMEY", transporterName: "AMEY", ownerOther: "AMEY" },
    ] as never);
    await ensureFuelCompanies();
    expect(prisma.fuelCompany.createMany).not.toHaveBeenCalled();

    resetFuelCompaniesMemo();
    vi.mocked(prisma.fuelCompany.findMany).mockResolvedValue([{ name: "AMEY" }, { name: "Amey Ahmed" }] as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([
      { ownerName: "Amey Ahmed", truckCompany: "Amey Ahmed", transporterName: "Amey Ahmed", ownerOther: "Amey Ahmed" },
    ] as never);
    await ensureFuelCompanies();
    expect(prisma.fuelCompany.deleteMany).toHaveBeenCalledWith({ where: { name: { in: ["AMEY"] } } });
  });

  it("retries after a failed seed instead of caching the error", async () => {
    vi.mocked(prisma.fuelCompany.count).mockRejectedValueOnce(new Error("db down"));
    await expect(ensureFuelCompanies()).rejects.toThrow(/db down/);
    vi.mocked(prisma.fuelCompany.count).mockResolvedValue(2);
    await ensureFuelCompanies();
    expect(prisma.fuelCompany.count).toHaveBeenCalledTimes(2);
  });
});
