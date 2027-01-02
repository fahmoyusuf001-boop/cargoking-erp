import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    setting: { findUnique: vi.fn() },
    billOfLading: { findMany: vi.fn() },
    depot: { findMany: vi.fn() },
    officeAlert: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), createMany: vi.fn(), update: vi.fn() },
    smsRecipient: { findMany: vi.fn() },
    smsOutbox: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { emptyBoard, syncEmptyAlerts } from "../src/server/transport-store";

const emptyUser = makePrincipal(["EMPTY"]);

describe("empty return alerts", () => {
  beforeEach(() => {
    vi.mocked(prisma.setting.findUnique).mockReset().mockResolvedValue(null);
    vi.mocked(prisma.billOfLading.findMany).mockReset().mockResolvedValue([]);
    vi.mocked(prisma.depot.findMany).mockReset().mockResolvedValue([]);
    vi.mocked(prisma.officeAlert.findMany).mockReset().mockResolvedValue([]);
    vi.mocked(prisma.officeAlert.findFirst).mockReset();
    vi.mocked(prisma.officeAlert.create).mockReset();
    vi.mocked(prisma.officeAlert.createMany).mockReset().mockResolvedValue({ count: 0 });
    vi.mocked(prisma.officeAlert.update).mockReset();
    vi.mocked(prisma.smsRecipient.findMany).mockReset().mockResolvedValue([]);
    vi.mocked(prisma.smsOutbox.findFirst).mockReset();
    vi.mocked(prisma.smsOutbox.findMany).mockReset().mockResolvedValue([]);
    vi.mocked(prisma.smsOutbox.create).mockReset();
  });

  it("loads /empty without syncing alerts or sending detention SMS on the page request", async () => {
    const board = await emptyBoard(emptyUser);
    expect(board.fresh).toEqual([]);
    expect(prisma.officeAlert.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.officeAlert.findFirst).not.toHaveBeenCalled();
    expect(prisma.officeAlert.create).not.toHaveBeenCalled();
    expect(prisma.officeAlert.createMany).not.toHaveBeenCalled();
    expect(prisma.smsOutbox.findFirst).not.toHaveBeenCalled();
    expect(prisma.smsRecipient.findMany).not.toHaveBeenCalled();
  });

  it("batches existing alert lookups and writes only missing detention rows", async () => {
    vi.mocked(prisma.officeAlert.findMany).mockResolvedValue([
      { id: "a1", module: "EMPTY", kind: "DETENTION", blId: "bl1", containerId: "c1", message: "old", status: "OPEN", createdAt: new Date("2026-12-01") },
    ] as never);
    const result = await syncEmptyAlerts([
      {
        id: "bl1",
        consignee: "Montblue",
        blNumber: "BL1",
        client: "Montblue",
        guaranteeExpiry: null,
        daysLeft: null,
        containers: [
          { id: "c1", number: "CCLU1", size: "40FT", returned: false, offloaded: null, dropped: null, depot: "", eirNumber: "", hasEir: false, truck: "", driver: "", loadingDate: "2026-12-20", detention: { days: 4, rate: 100, total: 400 } },
          { id: "c2", number: "CCLU2", size: "40FT", returned: false, offloaded: null, dropped: null, depot: "", eirNumber: "", hasEir: false, truck: "", driver: "", loadingDate: "2026-12-20", detention: { days: 4, rate: 100, total: 400 } },
        ],
      },
    ], "2026-12-20", 7);
    expect(prisma.officeAlert.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.officeAlert.findFirst).not.toHaveBeenCalled();
    expect(prisma.officeAlert.create).not.toHaveBeenCalled();
    expect(prisma.officeAlert.update).toHaveBeenCalledTimes(1);
    expect(prisma.officeAlert.createMany).toHaveBeenCalledTimes(1);
    expect(result.created).toBe(1);
    expect(result.updated).toBe(1);
  });
});
