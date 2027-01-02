import { beforeEach, describe, expect, it, vi } from "vitest";
import { fuelLookupQueryRaw, fuelLookupSql } from "./fuel-lookup-query";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => []),
    container: { findMany: vi.fn(async () => []) },
    billOfLading: { findMany: vi.fn(async () => []) },
    fuelRecord: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
    truck: { findFirst: vi.fn(async () => null) },
  },
}));

import { prisma } from "@/lib/prisma";
import { lookupFuelContext, lookupLooseFuel, suggestFuelContainers, suggestLooseBls } from "../src/server/fuel-store";

type ContainerRow = {
  id: string;
  number: string;
  bl: { blNumber: string; consignee: { name: string } };
};

type BlRow = {
  id: string;
  blNumber: string;
  cargoType: "LOOSE";
  consignee: { name: string };
};

const containers: ContainerRow[] = [];
const bills: BlRow[] = [];

function pad(value: number, width: number) {
  return String(value).padStart(width, "0");
}

describe("fuel lookup row caps", () => {
  beforeEach(() => {
    containers.length = 0;
    bills.length = 0;
    for (let index = 1; index <= 52; index += 1) {
      containers.push({
        id: `mrku-${index}`,
        number: index === 45 ? "MRKU 834-5701" : `MRKU${pad(index, 7)}`,
        bl: { blNumber: "280409967", consignee: { name: "Rongtai" } },
      });
    }
    containers.push({
      id: "mrku-late",
      number: "MRKU9101269",
      bl: { blNumber: "280409967", consignee: { name: "Rongtai" } },
    });
    for (let index = 1; index <= 409; index += 1) {
      containers.push({
        id: `aaau-${index}`,
        number: `AAAU${pad(index, 7)}`,
        bl: { blNumber: `BLAAA${index}`, consignee: { name: "Early Consignee" } },
      });
    }
    containers.sort((a, b) => a.number.localeCompare(b.number));

    for (let index = 1; index <= 409; index += 1) {
      bills.push({
        id: `loose-${index}`,
        blNumber: index === 405 ? "LOOSE BL 9101" : `LOOSEBL${pad(index, 4)}`,
        cargoType: "LOOSE",
        consignee: { name: index === 405 ? "Late Loose Mill" : "Loose Mill" },
      });
    }

    vi.mocked(prisma.container.findMany).mockImplementation(async (args?: { where?: { id?: { in?: string[] } } }) => {
      const ids = args?.where?.id?.in;
      const rows = ids ? containers.filter((row) => ids.includes(row.id)) : containers;
      return rows as never;
    });
    vi.mocked(prisma.billOfLading.findMany).mockImplementation(async (args?: { where?: { id?: { in?: string[] } } }) => {
      const ids = args?.where?.id?.in;
      const rows = ids ? bills.filter((row) => ids.includes(row.id)) : bills;
      return rows as never;
    });
    vi.mocked(prisma.$queryRaw).mockReset();
    vi.mocked(prisma.$queryRaw).mockImplementation(fuelLookupQueryRaw(
      async () => containers,
      async () => bills,
    ) as never);
    vi.mocked(prisma.fuelRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fuelRecord.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.truck.findFirst).mockResolvedValue(null);
  });

  it("finds a container after more than 40 rows share the same prefix, ignoring spaces, hyphens, and case", async () => {
    expect(containers.filter((row) => row.number.replace(/[\s-]+/g, "").toUpperCase().startsWith("MRKU")).length).toBeGreaterThan(40);
    const found = await lookupFuelContext("mrku 834-5701", "KDD281R");
    expect(found).toMatchObject({ found: true, blNumber: "280409967", consignee: "Rongtai", missing: "" });
    const late = await lookupFuelContext("MRKU9101269", "KDD281R");
    expect(late).toMatchObject({ found: true, blNumber: "280409967", consignee: "Rongtai", missing: "" });
    const sql = fuelLookupSql(vi.mocked(prisma.$queryRaw).mock.calls);
    expect(sql).toContain("regexp_replace");
    expect(sql).not.toMatch(/LIMIT 40\b/);
    expect(prisma.container.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ["mrku-45"] } },
    }));
  });

  it("suggests containers that sit past the first 400 numbers alphabetically", async () => {
    const alphabetical = [...containers].sort((a, b) => a.number.localeCompare(b.number));
    expect(alphabetical.findIndex((row) => fuelKey(row.number) === "MRKU8345701")).toBeGreaterThan(400);
    expect(alphabetical.findIndex((row) => row.number === "MRKU9101269")).toBeGreaterThan(400);
    await expect(suggestFuelContainers("834-5701")).resolves.toEqual([
      { number: "MRKU8345701", blNumber: "280409967", consignee: "Rongtai" },
    ]);
    await expect(suggestFuelContainers("MRKU910")).resolves.toEqual([
      { number: "MRKU9101269", blNumber: "280409967", consignee: "Rongtai" },
    ]);
    const sql = fuelLookupSql(vi.mocked(prisma.$queryRaw).mock.calls);
    expect(sql).toContain("regexp_replace");
    expect(sql).toContain("LIMIT 8");
    expect(sql).not.toMatch(/LIMIT 400\b/);
  });

  it("finds and suggests a Loose Cargo BL past the first 400 rows", async () => {
    expect(bills.findIndex((row) => row.blNumber === "LOOSE BL 9101")).toBeGreaterThan(400);
    const found = await lookupLooseFuel({ blNumber: "loose bl 9101", truckNumber: "KDD281R", fuelingDate: "2026-12-26" });
    expect(found).toMatchObject({ found: true, blNumber: "LOOSE BL 9101", consignee: "Late Loose Mill", missing: "" });
    const suggestions = await suggestLooseBls("9101");
    expect(suggestions).toEqual([{ blNumber: "LOOSE BL 9101", consignee: "Late Loose Mill" }]);
    const sql = fuelLookupSql(vi.mocked(prisma.$queryRaw).mock.calls);
    expect(sql).toContain("BillOfLading");
    expect(sql).not.toMatch(/LIMIT 400\b/);
  });
});

function fuelKey(value: string) {
  return value.replace(/[\s-]+/g, "").toUpperCase();
}
