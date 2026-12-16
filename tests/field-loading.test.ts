import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    billOfLading: { findUnique: vi.fn(), findMany: vi.fn() },
    fieldLoading: { create: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    fieldDoFollowUp: { create: vi.fn() },
    officeAlert: { updateMany: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), createMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { confirmLoadingIssues, containerSummary, daysSinceDo, displayBlNumber, doIssued, doIssuedOnDeliveryTab, entryRegistered, fieldConsigneeName, fieldShippingLine, followUpIssues, loadedByChoice, loadingEligible, loadingLate, missingPiece, nextFieldPanel, queueBucket, trucksFromFields, undoLoadingIssue, waitingSince } from "@/lib/field-loading";
import { doRecordTab } from "@/lib/office";
import { canConfirmFieldLoading, canSeeFieldLoading, canUndoFieldLoading, makePrincipal } from "@/lib/permissions";
import { confirmFieldLoading, logDoFollowUp, undoFieldLoading } from "@/server/field-loading";

const ready = {
  id: "bl1",
  blNumber: "BL100",
  entryStatus: "REGISTERED",
  officeEntryNumber: "26NBO100",
  dischargeDate: new Date("2026-12-01T12:00:00.000Z"),
  doRecord: { issued: true, issuedAt: new Date("2026-12-10T12:00:00.000Z") },
  fieldLoading: null,
  containers: [{ number: "TEMU1", dischargeDate: new Date("2026-12-01T12:00:00.000Z"), gatedInDate: null }],
};

describe("field loading eligibility", () => {
  it("needs a registered entry and a D.O. on the Delivery Order issued list, and stops once loaded", () => {
    const onTab = { issued: true, dischargeDate: "2026-12-01" };
    expect(entryRegistered({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100" })).toBe(true);
    expect(entryRegistered({ entryStatus: "REGISTERED", officeEntryNumber: "  " })).toBe(false);
    expect(doRecordTab({ doPaid: true, issued: true })).toBe("issued");
    expect(doIssuedOnDeliveryTab(onTab)).toBe(true);
    expect(doIssuedOnDeliveryTab({ issued: true })).toBe(false);
    expect(doIssued({ issued: false })).toBe(false);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", loaded: false, ...onTab })).toBe(true);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", loaded: true, ...onTab })).toBe(false);
    expect(loadingEligible({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "", loaded: false, ...onTab })).toBe(false);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", issued: false, dischargeDate: "2026-12-01", loaded: false })).toBe(false);
  });

  it("puts a file with only one of entry or D.O. on Awaiting, including old files", () => {
    const board = { dischargeDate: "2020-06-01" };
    const entryOnly = { entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: false, loaded: false };
    const doOnly = { entryStatus: "NOT_REGISTERED", officeEntryNumber: "", issued: true, loaded: false, ...board };
    expect(queueBucket(entryOnly)).toBe("awaiting");
    expect(missingPiece(entryOnly)).toBe("do");
    expect(queueBucket(doOnly)).toBe("awaiting");
    expect(missingPiece(doOnly)).toBe("entry");
    expect(queueBucket({ entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: true, loaded: false, ...board })).toBe("pending");
    expect(queueBucket({ entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: true, loaded: true, ...board })).toBe("delivered");
    expect(queueBucket({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "", issued: true, loaded: false })).toBe("out");
    expect(waitingSince({ ...doOnly, issuedAt: "2020-06-04", entryRegisteredAt: null })).toBe("2020-06-04");
    expect(waitingSince({ ...entryOnly, entryRegisteredAt: "2020-01-02", issuedAt: "2020-06-04" })).toBe("2020-01-02");
  });

  it("counts days since the D.O. and highlights only after two days", () => {
    expect(daysSinceDo("2026-12-14T12:00:00.000Z", "2026-12-16")).toBe(2);
    expect(loadingLate(2)).toBe(false);
    expect(daysSinceDo("2026-12-13T12:00:00.000Z", "2026-12-16")).toBe(3);
    expect(loadingLate(3)).toBe(true);
    expect(daysSinceDo(null, "2026-12-16")).toBeNull();
    expect(loadingLate(null)).toBe(false);
  });

  it("reads the loader and the trucks from the form", () => {
    const staff = [{ id: "u1", name: "Amina" }];
    expect(loadedByChoice({ loadedById: "u1" }, staff)).toEqual({ name: "Amina", userId: "u1" });
    expect(loadedByChoice({ loadedById: "u1", loadedByName: "Casual hand" }, staff)).toEqual({ name: "Casual hand", userId: null });
    expect(trucksFromFields({ truck_0: "KBA 123", container_0: "TEMU1", truck_1: "", container_1: "TEMU2", trucks: "extra" })).toBe("TEMU1 KBA 123; extra");
    expect(containerSummary(["TEMU1", "TEMU2"])).toBe("2 · TEMU1, TEMU2");
    expect(confirmLoadingIssues({ loadedOn: "2026-12-17", loadedBy: "Amina", today: "2026-12-16" })).toContain("Loading date cannot be in the future");
    expect(confirmLoadingIssues({ loadedOn: "2026-12-16", loadedBy: "  ", today: "2026-12-16" })).toContain("Who loaded is required");
    expect(confirmLoadingIssues({ loadedOn: "2026-12-16", loadedBy: "Amina", today: "2026-12-16" })).toEqual([]);
    expect(undoLoadingIssue("short")).toMatch(/8 characters/);
    expect(undoLoadingIssue("Wrong truck was recorded")).toBeNull();
    expect(followUpIssues({ chasedAt: "2026-12-16T18:00", chasedBy: "Amina", note: "Called the line", now: new Date("2026-12-16T16:00:00.000Z") })).toEqual([]);
    expect(followUpIssues({ chasedAt: "2026-12-16T20:00", chasedBy: "Amina", note: "Called the line", now: new Date("2026-12-16T12:00:00.000Z") })).toContain("Follow-up time cannot be in the future");
    expect(followUpIssues({ chasedAt: "", chasedBy: "", note: "no" })).toEqual(expect.arrayContaining(["Follow-up date and time are required", "Who chased is required", "A short note is required"]));
    let panel = { open: false, generation: 0 };
    panel = nextFieldPanel(panel, "toggle");
    expect(panel).toEqual({ open: true, generation: 0 });
    panel = nextFieldPanel(panel, "cancel");
    expect(panel).toEqual({ open: false, generation: 1 });
    panel = nextFieldPanel(panel, "toggle");
    panel = nextFieldPanel(panel, "toggle");
    expect(panel.open).toBe(false);
    expect(panel.generation).toBe(2);
    expect(displayBlNumber(",142654191886")).toBe("142654191886");
    expect(displayBlNumber("  147601987092, ")).toBe("147601987092");
    expect(fieldConsigneeName("  Northline  ")).toBe("Northline");
    expect(fieldConsigneeName("  ")).toBe("—");
    expect(fieldShippingLine("eve")).toBe("EVERGREEN");
    expect(fieldShippingLine("Evergreen")).toBe("EVERGREEN");
    expect(fieldShippingLine("")).toBe("—");
    expect(fieldShippingLine(null)).toBe("—");
  });
});

describe("field loading permissions", () => {
  it("lets every signed-in user look, Delivery Order access edit, and only an admin undo", () => {
    expect(canSeeFieldLoading(makePrincipal(["OTHER"]))).toBe(true);
    expect(canSeeFieldLoading(makePrincipal(["READ_ONLY"]))).toBe(true);
    expect(canSeeFieldLoading(null)).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["DELIVERY"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["OWNER"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["FIELD"]))).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["TRANSPORT"]))).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["ACCOUNTANT"]))).toBe(false);
    expect(canUndoFieldLoading(makePrincipal(["DELIVERY"]))).toBe(false);
    expect(canUndoFieldLoading(makePrincipal(["OWNER"]))).toBe(true);
    expect(canUndoFieldLoading(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
  });
});

describe("confirm and undo", () => {
  beforeEach(() => {
    vi.mocked(prisma.billOfLading.findUnique).mockReset();
    vi.mocked(prisma.user.findMany).mockReset();
    vi.mocked(prisma.fieldLoading.create).mockReset();
    vi.mocked(prisma.fieldLoading.delete).mockReset();
    vi.mocked(prisma.fieldLoading.findUnique).mockReset();
    vi.mocked(prisma.officeAlert.updateMany).mockReset();
    vi.mocked(prisma.officeAlert.findFirst).mockReset();
    vi.mocked(prisma.officeAlert.create).mockReset();
    vi.mocked(prisma.fieldDoFollowUp.create).mockReset();
    vi.mocked(writeAudit).mockReset();
  });

  it("saves a load and refuses a future date or a second confirmation", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(ready as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "u1", name: "Amina" }] as never);
    vi.mocked(prisma.fieldLoading.create).mockResolvedValue({ id: "load1" } as never);
    vi.mocked(prisma.officeAlert.updateMany).mockResolvedValue({ count: 1 } as never);
    const actor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    await confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", truck_0: "KBA1", container_0: "TEMU1" });
    expect(prisma.fieldLoading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ blId: "bl1", loadedByName: "Amina", loadedById: "u1", trucks: "TEMU1 KBA1", confirmedById: "do-1" }),
    });
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "CREATE", blId: "bl1" }));
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2999-01-01", loadedById: "u1" })).rejects.toThrow(/future/);
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({ ...ready, fieldLoading: { id: "load1" } } as never);
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1" })).rejects.toThrow(/already marked loaded/);
    await expect(confirmFieldLoading(makePrincipal(["TRANSPORT"]), { blId: "bl1", loadedOn: "2020-01-02", loadedByName: "Amina" })).rejects.toThrow(/Delivery Order/);
  });

  it("lets an admin undo with a reason and writes that reason to the audit", async () => {
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue({
      id: "load1",
      blId: "bl1",
      loadedOn: new Date("2026-12-16T12:00:00.000Z"),
      loadedByName: "Amina",
      trucks: "TEMU1 KBA1",
      notes: "",
      confirmedAt: new Date("2026-12-16T10:00:00.000Z"),
      confirmedBy: { name: "Field Person" },
      bl: { id: "bl1", blNumber: "BL100" },
    } as never);
    vi.mocked(prisma.fieldLoading.delete).mockResolvedValue({} as never);
    vi.mocked(prisma.officeAlert.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    await expect(undoFieldLoading(makePrincipal(["TRANSPORT"], { id: "t1" }), { blId: "bl1", reason: "Wrong truck was recorded" })).rejects.toThrow(/Admin or Super Admin/);
    expect(prisma.fieldLoading.delete).not.toHaveBeenCalled();
    await undoFieldLoading(makePrincipal(["OWNER"], { id: "admin-1" }), { blId: "bl1", reason: "Wrong truck was recorded" });
    expect(prisma.fieldLoading.delete).toHaveBeenCalledWith({ where: { id: "load1" } });
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "DELETE",
      summary: expect.stringContaining("Wrong truck was recorded"),
    }));
    await expect(undoFieldLoading(makePrincipal(["SUPER_ADMIN"], { id: "sa" }), { blId: "bl1", reason: "short" })).rejects.toThrow(/8 characters/);
  });

  it("logs a follow-up only while the D.O. is still not issued", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({
      id: "bl1",
      blNumber: "BL100",
      entryStatus: "REGISTERED",
      officeEntryNumber: "26NBO100",
      doRecord: { issued: false },
    } as never);
    vi.mocked(prisma.fieldDoFollowUp.create).mockResolvedValue({ id: "fu1" } as never);
    const actor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    await logDoFollowUp(actor, { blId: "bl1", chasedAt: "2020-01-02T09:30", chasedByName: "DO Person", note: "Asked shipping for the D.O." });
    expect(prisma.fieldDoFollowUp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ blId: "bl1", chasedByName: "DO Person", chasedById: "do-1", note: "Asked shipping for the D.O.", recordedById: "do-1" }),
    });
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({
      id: "bl1",
      blNumber: "BL100",
      entryStatus: "REGISTERED",
      officeEntryNumber: "26NBO100",
      dischargeDate: new Date("2026-12-01T12:00:00.000Z"),
      doRecord: { issued: true },
    } as never);
    await expect(logDoFollowUp(actor, { blId: "bl1", chasedAt: "2020-01-02T09:30", note: "Too late now" })).rejects.toThrow(/not waiting/);
    await expect(logDoFollowUp(makePrincipal(["TRANSPORT"]), { blId: "bl1", chasedAt: "2020-01-02T09:30", note: "Hello there" })).rejects.toThrow(/Delivery Order/);
  });
});
