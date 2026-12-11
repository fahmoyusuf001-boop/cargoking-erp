import { beforeEach, describe, expect, it, vi } from "vitest";

const { tx, prismaMock } = vi.hoisted(() => {
  const tx = {
    deletedFileLog: { create: vi.fn() },
    deposit: { updateMany: vi.fn() },
    supplierBill: { updateMany: vi.fn() },
    invoice: { findMany: vi.fn(), deleteMany: vi.fn() },
    receiptAllocation: { deleteMany: vi.fn() },
    billOfLading: { delete: vi.fn() },
    attachment: { findMany: vi.fn(async () => []) },
    storedFile: { deleteMany: vi.fn() },
  };
  const prismaMock = {
    billOfLading: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    bulkDeleteRequest: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    clientAssignment: { findMany: vi.fn(async () => []) },
    deleteRequest: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  };
  return { tx, prismaMock };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { writeAudit } from "@/lib/audit";
import { makePrincipal } from "../src/lib/permissions";
import { approveBillDeletion, bulkDeleteFiles, bulkDeleteMode, permanentlyDeleteBill, requestBillDeletion } from "../src/server/flow-store";

const bl = {
  id: "bl1",
  blNumber: "142650592941",
  consignee: { name: "HIGHPOINT" },
  officeClient: "KAISH",
  officeClientOther: null,
  officeEntryNumber: null,
  entryStation: null,
  containers: [{ number: "MSCU1", size: "40FT" }],
  payments: [],
};

describe("permanent delete and delete requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.billOfLading.findFirst.mockResolvedValue(bl);
    prismaMock.deleteRequest.findFirst.mockResolvedValue(null);
    prismaMock.deleteRequest.create.mockResolvedValue({});
    tx.invoice.findMany.mockResolvedValue([]);
    tx.deletedFileLog.create.mockResolvedValue({});
    tx.billOfLading.delete.mockResolvedValue({});
  });

  it("lets an Updates editor request deletion without removing the file", async () => {
    const updates = makePrincipal(["UPDATES"], { id: "updates", email: "updates@cargokingexp.co.ke", updatesEditor: true });
    await requestBillDeletion(updates, "bl1", "Entered twice");
    expect(prismaMock.deleteRequest.create).toHaveBeenCalledWith({
      data: { blId: "bl1", reason: "Entered twice", requestedById: "updates" },
    });
    expect(writeAudit).toHaveBeenCalled();
    expect(tx.billOfLading.delete).not.toHaveBeenCalled();
  });

  it("hard-deletes on Super Admin approval and keeps a tombstone that does not hold the BL number", async () => {
    const admin = makePrincipal(["SUPER_ADMIN"], { id: "super", name: "Amina", email: "lead@cargokingexp.co.ke" });
    prismaMock.deleteRequest.findUnique.mockResolvedValue({ id: "req1", blId: "bl1", status: "PENDING", reason: "Entered twice" });
    await approveBillDeletion(admin, "req1");
    expect(tx.deletedFileLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ blNumber: "142650592941", reason: "Entered twice", deletedBy: "Amina" }),
    }));
    expect(tx.billOfLading.delete).toHaveBeenCalledWith({ where: { id: "bl1" } });
  });

  it("refuses a delete request from a read-only Updates login", async () => {
    const updates = makePrincipal(["UPDATES"], { id: "updates", email: "updates@cargokingexp.co.ke" });
    await expect(requestBillDeletion(updates, "bl1", "Entered twice")).rejects.toThrow(/read only/);
    expect(prismaMock.deleteRequest.create).not.toHaveBeenCalled();
  });

  it("refuses a direct delete from someone who is not Super Admin", async () => {
    const updates = makePrincipal(["UPDATES"], { id: "updates", email: "updates@cargokingexp.co.ke" });
    await expect(permanentlyDeleteBill(updates, "bl1", "Entered twice")).rejects.toThrow(/Super Admin/);
    expect(tx.billOfLading.delete).not.toHaveBeenCalled();
  });

  it("gives Super Admin an immediate bulk delete and Admins a request", () => {
    process.env.OWNER_EMAIL = "fahmoyusuf001@gmail.com";
    expect(bulkDeleteMode(makePrincipal(["SUPER_ADMIN"], { email: "lead@cargokingexp.co.ke" }))).toBe("erase");
    expect(bulkDeleteMode(makePrincipal(["UPDATES"], { email: "fahmoyusuf001@gmail.com" }))).toBe("erase");
    expect(bulkDeleteMode(makePrincipal(["OWNER"], { email: "admin@cargokingexp.co.ke" }))).toBe("request");
    expect(bulkDeleteMode(makePrincipal(["UPDATES"], { email: "updates@cargokingexp.co.ke" }))).toBeNull();
  });

  it("deletes the selected files immediately for Super Admin after DELETE", async () => {
    const admin = makePrincipal(["SUPER_ADMIN"], { id: "super", name: "Amina", email: "lead@cargokingexp.co.ke" });
    prismaMock.billOfLading.findMany.mockResolvedValue([
      { id: "bl1", blNumber: "142650592941" },
      { id: "bl2", blNumber: "HUA1" },
    ]);
    const result = await bulkDeleteFiles(admin, ["bl1", "bl2"], "DELETE", "");
    expect(result).toEqual({ mode: "erase", count: 2 });
    expect(tx.billOfLading.delete).toHaveBeenCalledTimes(2);
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      summary: expect.stringContaining("Permanently deleted 2 files"),
    }));
  });

  it("stores one bulk request for an Admin and deletes nothing", async () => {
    const admin = makePrincipal(["OWNER"], { id: "owner", name: "Halima", email: "admin@cargokingexp.co.ke" });
    prismaMock.billOfLading.findMany.mockResolvedValue([{ id: "bl1", blNumber: "142650592941" }, { id: "bl2", blNumber: "HUA1" }]);
    const result = await bulkDeleteFiles(admin, ["bl1", "bl2"], "", "Duplicates");
    expect(result).toEqual({ mode: "request", count: 2 });
    expect(prismaMock.bulkDeleteRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ count: 2, reason: "Duplicates", requestedById: "owner", blNumbers: "142650592941, HUA1" }),
    });
    expect(tx.billOfLading.delete).not.toHaveBeenCalled();
  });

  it("refuses bulk delete from everyone else", async () => {
    const updates = makePrincipal(["UPDATES"], { id: "updates", email: "updates@cargokingexp.co.ke" });
    await expect(bulkDeleteFiles(updates, ["bl1"], "DELETE", "")).rejects.toThrow(/admin/i);
    expect(tx.billOfLading.delete).not.toHaveBeenCalled();
  });
});
