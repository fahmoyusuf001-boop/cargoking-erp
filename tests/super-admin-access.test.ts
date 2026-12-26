import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    depot: { findUnique: vi.fn(), update: vi.fn() },
    smsRecipient: { findUnique: vi.fn(), update: vi.fn() },
    recordDeleteRequest: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn(), update: vi.fn() },
    userRole: { findMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn(), upsert: vi.fn() },
    role: { upsert: vi.fn(), findUnique: vi.fn() },
    rolePermission: { upsert: vi.fn() },
    clientAssignment: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  },
}));
vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));

import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { SUPER_ADMIN_USER_MESSAGE } from "../src/lib/account-guards";
import { makePrincipal } from "../src/lib/permissions";
import { POST as usersPost } from "../src/app/api/admin/users/route";
import { POST as erasePost } from "../src/app/api/files/erase/route";
import { POST as decidePost } from "../src/app/api/files/delete-request/decide/route";
import { POST as bulkDecidePost } from "../src/app/api/files/bulk-delete/decide/route";
import { POST as recordDecidePost } from "../src/app/api/admin/record-delete/route";
import { archiveDepot, archiveSmsRecipient } from "../src/server/transport-store";
import { addUserRole, approveAccount, changeRole, deactivateAccount, rejectAccount, removeUserRole, setClientAssignments } from "../src/server/flow-store";
import { saveUserRoles } from "../src/server/mutations";

const admin = makePrincipal(["OWNER"], { id: "admin", email: "admin@cargokingexp.co.ke", name: "Admin" });
const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "super", email: "lead@cargokingexp.co.ke", name: "Lead" });

function formRequest(path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request(`http://localhost${path}`, { method: "POST", headers: { accept: "application/json" }, body });
}

describe("super admin only", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(prisma.depot.findUnique).mockReset();
    vi.mocked(prisma.depot.update).mockReset();
    vi.mocked(prisma.recordDeleteRequest.findFirst).mockReset();
    vi.mocked(prisma.recordDeleteRequest.create).mockReset();
    vi.mocked(writeAudit).mockReset();
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(prisma.user.update).mockReset();
  });

  it("returns 403 from every user, role and direct-delete endpoint for an Admin", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(admin);
    const userActions = ["approve", "reject", "deactivate", "email", "add-role", "remove-role", "clients", "reassign", "updates-editor"];
    for (const action of userActions) {
      const response = await usersPost(formRequest("/api/admin/users", { action, userId: "person", role: "DELIVERY", reason: "no" }));
      expect(response.status, action).toBe(403);
      expect(await response.json()).toMatchObject({ error: SUPER_ADMIN_USER_MESSAGE });
    }
    const erase = await erasePost(formRequest("/api/files/erase", { blId: "bl", reason: "gone" }));
    expect(erase.status).toBe(403);
    const decide = await decidePost(formRequest("/api/files/delete-request/decide", { requestId: "r", decision: "approve" }));
    expect(decide.status).toBe(403);
    const bulk = await bulkDecidePost(formRequest("/api/files/bulk-delete/decide", { requestId: "r", decision: "approve" }));
    expect(bulk.status).toBe(403);
    const record = await recordDecidePost(formRequest("/api/admin/record-delete", { requestId: "r", decision: "approve" }));
    expect(record.status).toBe(303);
    expect(record.headers.get("location")).toMatch(/error=/);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.depot.update).not.toHaveBeenCalled();
  });

  it("blocks an Admin in the user and role functions, and lets a Super Admin reject", async () => {
    await expect(approveAccount(admin, "person")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(rejectAccount(admin, "person", "no")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(deactivateAccount(admin, "person")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(addUserRole(admin, "person", "DELIVERY")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(removeUserRole(admin, "person", "DELIVERY")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(changeRole(admin, "person", "DELIVERY")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(setClientAssignments(admin, "person", [], [])).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(saveUserRoles(admin, "person", ["DELIVERY"])).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "waiting",
      name: "Botan abdiaziz",
      email: "firstname.secondname@cargokingexp.co.ke",
      active: false,
      signupRejectReason: null,
      roles: [],
      clientAssignments: [],
    } as never);
    await rejectAccount(superAdmin, "waiting", "invalid name");
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "waiting" },
      data: { signupRejectReason: "invalid name", active: false },
    });
  });

  it("turns an Admin depot removal into a request and does not remove it", async () => {
    vi.mocked(prisma.depot.findUnique).mockResolvedValue({ id: "depot-1", name: "Mombasa", active: true } as never);
    vi.mocked(prisma.recordDeleteRequest.findFirst).mockResolvedValue(null);
    const result = await archiveDepot(admin, "depot-1", "Closed");
    expect(result).toBe("requested");
    expect(prisma.depot.update).not.toHaveBeenCalled();
    expect(prisma.recordDeleteRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entity: "Depot", entityId: "depot-1", label: "Mombasa", reason: "Closed", requestedById: "admin" }),
    });
    expect(vi.mocked(writeAudit).mock.calls[0][0].summary).toMatch(/Delete requested for Depot Mombasa/);
  });

  it("lets a Super Admin remove a depot immediately", async () => {
    vi.mocked(prisma.depot.findUnique).mockResolvedValue({ id: "depot-1", name: "Mombasa", active: true } as never);
    const result = await archiveDepot(superAdmin, "depot-1");
    expect(result).toBe("removed");
    expect(prisma.depot.update).toHaveBeenCalledWith({ where: { id: "depot-1" }, data: { active: false } });
    expect(prisma.recordDeleteRequest.create).not.toHaveBeenCalled();
  });

  it("turns an Admin SMS removal into a request", async () => {
    vi.mocked(prisma.smsRecipient.findUnique).mockResolvedValue({ id: "sms-1", name: "Anzal", phone: "+254700000000", active: true } as never);
    vi.mocked(prisma.recordDeleteRequest.findFirst).mockResolvedValue(null);
    const result = await archiveSmsRecipient(admin, "sms-1", "Left");
    expect(result).toBe("requested");
    expect(prisma.smsRecipient.update).not.toHaveBeenCalled();
  });
});
