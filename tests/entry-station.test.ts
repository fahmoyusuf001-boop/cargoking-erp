import { beforeEach, describe, expect, it, vi } from "vitest";
import { nairobiToday } from "../src/lib/dates";
import { clearanceStationFromEntry, effectiveClearance, entryLocksClearance } from "../src/lib/office";
import { fieldClearancePlace } from "../src/lib/field-loading";
import { planLocationsMixed } from "../src/lib/field-loading-plan";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    billOfLading: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    tripRate: { findMany: vi.fn(async () => [{ name: "Nairobi" }]) },
    container: { findMany: vi.fn(async () => []), update: vi.fn(), create: vi.fn(), delete: vi.fn(), updateMany: vi.fn() },
    client: { findFirst: vi.fn(async () => ({ id: "house" })), create: vi.fn() },
    consignee: { findFirst: vi.fn(async () => ({ id: "consignee" })), create: vi.fn() },
    shippingLine: { findFirst: vi.fn(async () => null) },
    accountingSheet: { updateMany: vi.fn() },
    vesselCheck: { findFirst: vi.fn(async () => null) },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/server/client-access", () => ({
  visibleFileId: vi.fn(async () => "bl-102"),
  officeAccessWhere: vi.fn(async () => ({})),
  viewerPrincipal: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

vi.mock("@/server/vessel-arrival", () => ({
  applyEstimatedPortDates: vi.fn(async () => undefined),
  arrivalLabel: vi.fn(() => ""),
  vesselKey: vi.fn(() => "|"),
}));

import { prisma } from "@/lib/prisma";
import { backfillEntryClearanceStations, saveClearanceStation, saveEntry, saveUpdateFile } from "../src/server/office-store";

const editor = {
  id: "updates-1",
  name: "Updates",
  email: "updates@demo.cargoking.test",
  updatesEditor: true,
  roles: [{ role: { key: "UPDATES" } }],
};

const fileInput = {
  blNumber: "BL102",
  consigneeName: "DEMO Consignee",
  client: "KAISH",
  cargoType: "CONTAINERIZED" as const,
  dateReceived: "2026-12-20",
  eta: "2026-12-22",
  goodsDescription: "DEMO GOODS",
  dangerousCargo: "no",
  containers: [{ size: "40FT", number: "DMOU1234567", kind: "GENERAL", weightKg: "26800", dischargeDate: "2026-12-21" }],
  weightKg: null,
  cbm: null,
  finalDestinationTown: "NAIROBI",
  clearanceStation: "CNT/PORT CLEARANCE",
  dischargeStatus: "DISCHARGED",
  dischargedCount: 1,
};

function registeredFile(overrides: Record<string, unknown> = {}) {
  return {
    id: "bl-102",
    blNumber: "BL102",
    officeClient: "KAISH",
    officeClientOther: null,
    officeEntryNumber: "26MBAIM0102",
    entryStatus: "REGISTERED",
    entryStation: "FOCUS",
    entryRegisteredAt: new Date("2026-12-22T09:00:00.000Z"),
    clearanceStation: "FOCUS",
    clearanceStationOther: null,
    closedAt: null,
    dangerousCargo: false,
    imdgClass: null,
    unNumber: null,
    vessel: null,
    voyage: null,
    consignee: { name: "DEMO Consignee" },
    shippingLine: null,
    containers: [{ id: "c1", number: "DMOU1234567", size: "40FT", containerType: "GENERAL", emptyReturn: null, dischargeDate: new Date("2026-12-21T12:00:00.000Z") }],
    ...overrides,
  };
}

describe("entry station becomes the final clearance station", () => {
  it("maps FOCUS, CNT and MCT onto the file station names", () => {
    expect(clearanceStationFromEntry("FOCUS")).toEqual({ station: "FOCUS", other: "" });
    expect(clearanceStationFromEntry("CNT")).toEqual({ station: "CNT/PORT CLEARANCE", other: "" });
    expect(clearanceStationFromEntry("MCT")).toEqual({ station: "MCT", other: "" });
    expect(clearanceStationFromEntry("")).toBeNull();
  });

  it("uses the registered entry station and keeps the file station when none is selected", () => {
    expect(effectiveClearance({
      entryStatus: "REGISTERED",
      officeEntryNumber: "26MBAIM0102",
      entryStation: "FOCUS",
      clearanceStation: "CNT/PORT CLEARANCE",
    })).toEqual({ station: "FOCUS", other: "" });
    expect(effectiveClearance({
      entryStatus: "REGISTERED",
      officeEntryNumber: "26MBAIM0102",
      entryStation: "",
      clearanceStation: "MCT",
    })).toEqual({ station: "MCT", other: "" });
    expect(effectiveClearance({
      entryStatus: "NOT_REGISTERED",
      entryStation: "FOCUS",
      clearanceStation: "CNT/PORT CLEARANCE",
    })).toEqual({ station: "CNT/PORT CLEARANCE", other: "" });
    expect(entryLocksClearance({ entryStatus: "REGISTERED", officeEntryNumber: "26MBAIM0102", entryStation: "FOCUS" })).toBe(true);
    expect(entryLocksClearance({ entryStatus: "REGISTERED", officeEntryNumber: "26MBAIM0102", entryStation: "" })).toBe(false);
  });

  it("lets Field Loading combine files that share the entry station", () => {
    const moved = fieldClearancePlace({
      entryStatus: "REGISTERED",
      officeEntryNumber: "26MBAIM0102",
      entryStation: "FOCUS",
      clearanceStation: "CNT/PORT CLEARANCE",
    });
    const alreadyFocus = fieldClearancePlace({ clearanceStation: "FOCUS" });
    const stillPort = fieldClearancePlace({ clearanceStation: "CNT/PORT CLEARANCE" });
    expect(moved).toEqual({ key: "foc", label: "FOC" });
    expect(planLocationsMixed([{ locationKey: moved.key }, { locationKey: alreadyFocus.key }])).toBe(false);
    expect(planLocationsMixed([{ locationKey: moved.key }, { locationKey: stillPort.key }])).toBe(true);
  });
});

describe("saving entry and file station", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue(editor as never);
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.billOfLading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.accountingSheet.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.container.update).mockResolvedValue({} as never);
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ number: "DMOU1234567", containerType: "GENERAL", weightKg: 26800 }] as never);
  });

  it("overrides the file station when entry is registered at FOCUS", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile({
      entryStatus: null,
      officeEntryNumber: null,
      entryStation: null,
      clearanceStation: "CNT/PORT CLEARANCE",
    }) as never);
    await saveEntry("updates-1", "bl-102", { status: "REGISTERED", entryNumber: `${nairobiToday().slice(2, 4)}MBAIM0102`, station: "FOCUS", gates: [] });
    expect(prisma.billOfLading.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entryStatus: "REGISTERED",
        entryStation: "FOCUS",
        clearanceStation: "FOCUS",
        clearanceStationOther: null,
      }),
    }));
  });

  it("accepts a previous-year entry number when the year has just rolled over", async () => {
    const previousYear = String((Number(nairobiToday().slice(0, 4)) - 1) % 100).padStart(2, "0");
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile({
      entryStatus: null,
      officeEntryNumber: null,
      entryStation: null,
      clearanceStation: "CNT/PORT CLEARANCE",
    }) as never);
    await saveEntry("updates-1", "bl-102", { status: "REGISTERED", entryNumber: `${previousYear}MBAIM0102`, station: "FOCUS", gates: [] });
    expect(prisma.billOfLading.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        entryStatus: "REGISTERED",
        entryStation: "FOCUS",
        clearanceStation: "FOCUS",
        clearanceStationOther: null,
      }),
    }));
  });

  it("applies a later entry station edit", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile() as never);
    await saveEntry("updates-1", "bl-102", { status: "REGISTERED", entryNumber: `${nairobiToday().slice(2, 4)}MBAIM0102`, station: "MCT", gates: [] });
    expect(prisma.billOfLading.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ entryStation: "MCT", clearanceStation: "MCT" }),
    }));
  });

  it("keeps the file station when a registered entry has no station", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile({
      entryStation: null,
      clearanceStation: "MCT",
    }) as never);
    await expect(saveEntry("updates-1", "bl-102", { status: "REGISTERED", entryNumber: `${nairobiToday().slice(2, 4)}MBAIM0102`, station: "", gates: [] })).rejects.toMatchObject({
      message: "Station of registration is required",
    });
    expect(prisma.billOfLading.update).not.toHaveBeenCalled();
  });

  it("does not let a later file save restore the old station", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile({ clearanceStation: "FOCUS" }) as never);
    await saveUpdateFile({ ...fileInput, clearanceStation: "CNT/PORT CLEARANCE" }, "bl-102", "updates-1");
    expect(prisma.billOfLading.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ clearanceStation: "FOCUS", clearanceStationOther: null }),
    }));
  });

  it("refuses a station-of-clearance edit after the entry station is saved", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(registeredFile() as never);
    await expect(saveClearanceStation("updates-1", "bl-102", "CNT/PORT CLEARANCE", "")).rejects.toMatchObject({
      message: "Station of registration is final. Change it on Entry registration.",
    });
  });

  it("backfills open files and leaves delivered shipments unchanged", async () => {
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([
      registeredFile({
        id: "open-1",
        clearanceStation: "CNT/PORT CLEARANCE",
        containers: [{ number: "DMOU1" }],
        fieldLoadings: [],
      }),
      registeredFile({
        id: "done-1",
        clearanceStation: "CNT/PORT CLEARANCE",
        containers: [{ number: "DMOU2" }],
        fieldLoadings: [{ gateOutAt: new Date("2026-12-20T12:00:00.000Z"), lines: [{ containerNumber: "DMOU2", gateOutAt: new Date("2026-12-20T12:00:00.000Z") }] }],
      }),
    ] as never);
    const updated = await backfillEntryClearanceStations();
    expect(updated).toBe(1);
    expect(prisma.billOfLading.update).toHaveBeenCalledTimes(1);
    expect(prisma.billOfLading.update).toHaveBeenCalledWith({
      where: { id: "open-1" },
      data: { clearanceStation: "FOCUS", clearanceStationOther: null },
    });
  });
});
