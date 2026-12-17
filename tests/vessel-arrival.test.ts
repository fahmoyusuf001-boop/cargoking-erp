import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    billOfLading: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    vesselCheck: { findFirst: vi.fn(), create: vi.fn(), createMany: vi.fn() },
    container: { update: vi.fn() },
    officeAlert: { findFirst: vi.fn(), create: vi.fn() },
    user: { findMany: vi.fn() },
    clientAssignment: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/mail", () => ({ ownerAlertEmails: () => [], sendMail: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { canConfirmVesselArrival, makePrincipal } from "@/lib/permissions";
import { checkOpenVessels } from "@/server/vessel-check";
import { applyEstimatedPortDates } from "@/server/vessel-arrival";
import { estimatedPortDay, fetchFailureDetail, settlePortDate, vesselHasArrived } from "@/lib/vessel-arrival";

const openFile = {
  id: "bl1",
  blNumber: "BL100",
  vessel: "Kota Gadang",
  voyage: "225W",
  officeClient: "KAISH",
  officeClientOther: null,
  consignee: { name: "Northline" },
};

describe("vessel arrival and estimated discharge", () => {
  beforeEach(() => {
    vi.mocked(prisma.billOfLading.findMany).mockReset();
    vi.mocked(prisma.billOfLading.findUnique).mockReset();
    vi.mocked(prisma.billOfLading.update).mockReset();
    vi.mocked(prisma.vesselCheck.create).mockReset();
    vi.mocked(prisma.vesselCheck.createMany).mockReset();
    vi.mocked(prisma.vesselCheck.findFirst).mockReset();
    vi.mocked(prisma.container.update).mockReset();
    vi.mocked(prisma.officeAlert.findFirst).mockReset();
    vi.mocked(prisma.officeAlert.create).mockReset();
    vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.clientAssignment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  });

  it("keeps discharge blank until the vessel is arrived, then estimates ETA + 1", () => {
    expect(estimatedPortDay("2026-12-16")).toBe("2026-12-17");
    expect(vesselHasArrived("EXPECTED")).toBe(false);
    expect(vesselHasArrived("AT_ANCHORAGE")).toBe(true);
    expect(vesselHasArrived("BERTHED")).toBe(true);
    expect(settlePortDate({ arrived: false, eta: "2026-12-16", current: null, estimated: false, confirmed: false, fromStaff: false })).toEqual({ value: null, estimated: false, confirmed: false });
    expect(settlePortDate({ arrived: true, eta: "2026-12-16", current: null, estimated: false, confirmed: false, fromStaff: false })).toEqual({ value: "2026-12-17", estimated: true, confirmed: false });
    expect(settlePortDate({ arrived: true, eta: "2026-12-20", current: "2026-12-17", estimated: true, confirmed: false, fromStaff: false })).toEqual({ value: "2026-12-21", estimated: true, confirmed: false });
    expect(settlePortDate({ arrived: true, eta: "2026-12-20", current: "2026-12-18", estimated: false, confirmed: true, fromStaff: false })).toEqual({ value: "2026-12-18", estimated: false, confirmed: true });
    expect(settlePortDate({ arrived: false, eta: "2026-12-16", current: "2026-12-18", estimated: false, confirmed: true, fromStaff: false })).toEqual({ value: "2026-12-18", estimated: false, confirmed: true });
    expect(settlePortDate({ arrived: true, eta: "2026-12-16", current: "2026-12-17", estimated: true, confirmed: false, submitted: "2026-12-19", fromStaff: true })).toEqual({ value: "2026-12-19", estimated: false, confirmed: true });
    expect(settlePortDate({ arrived: true, eta: "2026-12-18", current: "2026-12-17", estimated: true, confirmed: false, submitted: "2026-12-17", fromStaff: true })).toEqual({ value: "2026-12-19", estimated: true, confirmed: false });
  });

  it("names the TLS or network cause instead of a bare fetch failed", () => {
    const error = new TypeError("fetch failed");
    Object.assign(error, { cause: Object.assign(new Error("unable to verify the first certificate"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }) });
    expect(fetchFailureDetail(error)).toContain("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    expect(fetchFailureDetail(error)).toContain("fetch failed");
  });

  it("records a failed check with the cause and does not throw", async () => {
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([openFile] as never);
    vi.mocked(prisma.vesselCheck.createMany).mockResolvedValue({ count: 1 } as never);
    const cause = Object.assign(new Error("unable to verify the first certificate"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" });
    const error = new TypeError("fetch failed");
    Object.assign(error, { cause });
    const result = await checkOpenVessels(async () => { throw error; });
    expect(result).toEqual({ checked: 1, failed: true });
    expect(prisma.vesselCheck.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ blId: "bl1", status: "CHECK_FAILED", detail: expect.stringContaining("UNABLE_TO_VERIFY_LEAF_SIGNATURE") })],
    });
    expect(prisma.billOfLading.update).not.toHaveBeenCalled();
  });

  it("marks an automatic Mombasa arrival and does not overwrite a confirmed date", async () => {
    vi.mocked(prisma.billOfLading.findMany).mockResolvedValue([openFile] as never);
    vi.mocked(prisma.vesselCheck.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.vesselCheck.create).mockResolvedValue({} as never);
    vi.mocked(prisma.billOfLading.findUnique).mockImplementation(async (args) => {
      if ((args as { select?: { vesselArrivedAt?: boolean } }).select?.vesselArrivedAt) {
        return { vesselArrivedAt: null, vesselArrivalHold: false } as never;
      }
      return {
        id: "bl1",
        blNumber: "BL100",
        vessel: "Kota Gadang",
        voyage: "225W",
        eta: new Date("2026-12-16T12:00:00.000Z"),
        dischargeDate: null,
        dischargeEstimated: false,
        dischargeConfirmed: false,
        gateInDate: null,
        gateEstimated: false,
        gateConfirmed: false,
        vesselArrivedAt: new Date("2026-12-16T08:00:00.000Z"),
        vesselArrivalSource: "AUTO",
        vesselArrivedById: null,
        vesselArrivalHold: false,
        arrivalDate: null,
        containers: [
          { id: "c1", number: "TEMU1000001", dischargeDate: new Date("2026-12-01T12:00:00.000Z"), dischargeEstimated: false, dischargeConfirmed: true, gatedInDate: null, gateEstimated: false, gateConfirmed: false },
          { id: "c2", number: "TEMU1000002", dischargeDate: null, dischargeEstimated: false, dischargeConfirmed: false, gatedInDate: null, gateEstimated: false, gateConfirmed: false },
        ],
      } as never;
    });
    vi.mocked(prisma.billOfLading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.container.update).mockResolvedValue({} as never);
    vi.mocked(prisma.officeAlert.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    const result = await checkOpenVessels(async () => ({
      sightings: [{ name: "Kota Gadang", voyage: "225W", status: "BERTHED", berth: "16", source: "movement" }],
      sourceUrl: "https://kpa.co.ke/ShippingMovement",
    }));
    expect(result.failed).toBe(false);
    const writes = vi.mocked(prisma.container.update).mock.calls.map((call) => call[0]);
    const kept = writes.find((write) => write.where.id === "c1");
    const filled = writes.find((write) => write.where.id === "c2");
    expect(kept?.data).toEqual(expect.objectContaining({ dischargeConfirmed: true, dischargeEstimated: false }));
    expect(kept?.data.dischargeDate).toEqual(new Date("2026-12-01T12:00:00.000Z"));
    expect(filled?.data).toEqual(expect.objectContaining({ dischargeEstimated: true, dischargeConfirmed: false, gateEstimated: true }));
    expect(filled?.data.dischargeDate).toEqual(new Date("2026-12-17T12:00:00.000Z"));
  });

  it("lets Updates, operations, Admin and Super Admin confirm arrival", () => {
    expect(canConfirmVesselArrival(makePrincipal(["UPDATES"]))).toBe(true);
    expect(canConfirmVesselArrival(makePrincipal(["CLEARING_OFFICER"]))).toBe(true);
    expect(canConfirmVesselArrival(makePrincipal(["OWNER"]))).toBe(true);
    expect(canConfirmVesselArrival(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canConfirmVesselArrival(makePrincipal(["FIELD"]))).toBe(false);
    expect(canConfirmVesselArrival(makePrincipal(["DELIVERY"]))).toBe(false);
  });

  it("clears an estimate when arrival is held and leaves a confirmed date", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({
      id: "bl1",
      blNumber: "BL100",
      vessel: "Kota Gadang",
      voyage: "225W",
      eta: new Date("2026-12-16T12:00:00.000Z"),
      dischargeDate: new Date("2026-12-17T12:00:00.000Z"),
      dischargeEstimated: true,
      dischargeConfirmed: false,
      gateInDate: new Date("2026-12-02T12:00:00.000Z"),
      gateEstimated: false,
      gateConfirmed: true,
      vesselArrivedAt: null,
      vesselArrivalSource: "MANUAL",
      vesselArrivedById: "user-1",
      vesselArrivalHold: true,
      arrivalDate: new Date("2026-12-02T12:00:00.000Z"),
      containers: [],
    } as never);
    vi.mocked(prisma.billOfLading.update).mockResolvedValue({} as never);
    await applyEstimatedPortDates("bl1");
    expect(prisma.billOfLading.update).toHaveBeenCalledWith({
      where: { id: "bl1" },
      data: expect.objectContaining({
        dischargeDate: null,
        dischargeEstimated: false,
        gateInDate: new Date("2026-12-02T12:00:00.000Z"),
        gateConfirmed: true,
      }),
    });
  });
});
