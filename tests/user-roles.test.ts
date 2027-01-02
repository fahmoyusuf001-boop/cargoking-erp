import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    userRole: { upsert: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn() },
    role: { upsert: vi.fn(), findUnique: vi.fn() },
    rolePermission: { upsert: vi.fn() },
    clientAssignment: { deleteMany: vi.fn(), update: vi.fn() },
  },
}));

import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { makePrincipal } from "../src/lib/permissions";
import { addUserRole, reassignClients, removeUserRole } from "../src/server/flow-store";

const admin = makePrincipal(["SUPER_ADMIN"], { id: "owner", email: "fahmoyusuf001@gmail.com" });

describe("adding and removing roles", () => {
  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(prisma.userRole.upsert).mockReset();
    vi.mocked(prisma.userRole.deleteMany).mockReset();
    vi.mocked(prisma.userRole.findMany).mockReset();
    vi.mocked(prisma.role.upsert).mockReset();
    vi.mocked(prisma.role.findUnique).mockReset();
    vi.mocked(prisma.rolePermission.upsert).mockReset();
    vi.mocked(prisma.clientAssignment.deleteMany).mockReset();
    vi.mocked(prisma.clientAssignment.update).mockReset();
    vi.mocked(writeAudit).mockReset();
    vi.mocked(prisma.role.upsert).mockResolvedValue({ id: "role-updates" } as never);
    vi.mocked(prisma.rolePermission.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.userRole.upsert).mockResolvedValue({} as never);
  });

  it("adds a role and keeps the ones already on the account", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "halima",
      name: "HALIMA.IBRAHIM",
      email: "halima.adan@cargokingexp.co.ke",
      roles: [{ role: { key: "ACCOUNTANT" } }],
      clientAssignments: [],
    } as never);
    await addUserRole(admin, "halima", "UPDATES");
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
    expect(prisma.userRole.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_roleId: { userId: "halima", roleId: "role-updates" } },
      create: { userId: "halima", roleId: "role-updates" },
    }));
    expect(vi.mocked(writeAudit).mock.calls[0][0].summary).toMatch(/ACCOUNTANT -> ACCOUNTANT, UPDATES/);
  });

  it("says so when that role is already on the account", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "halima",
      name: "HALIMA.IBRAHIM",
      email: "halima.adan@cargokingexp.co.ke",
      roles: [{ role: { key: "ACCOUNTANT" } }],
      clientAssignments: [],
    } as never);
    await expect(addUserRole(admin, "halima", "ACCOUNTANT")).rejects.toThrow(/already has this role/);
    expect(prisma.userRole.upsert).not.toHaveBeenCalled();
  });

  it("removes one role and leaves the others", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "halima",
      name: "HALIMA.IBRAHIM",
      email: "halima.adan@cargokingexp.co.ke",
      roles: [{ role: { key: "ACCOUNTANT" } }, { role: { key: "UPDATES" } }],
      clientAssignments: [],
    } as never);
    vi.mocked(prisma.role.findUnique).mockResolvedValue({ id: "role-updates" } as never);
    await removeUserRole(admin, "halima", "UPDATES");
    expect(prisma.userRole.deleteMany).toHaveBeenCalledWith({ where: { userId: "halima", roleId: "role-updates" } });
    expect(vi.mocked(writeAudit).mock.calls[0][0].summary).toMatch(/ACCOUNTANT, UPDATES -> ACCOUNTANT/);
  });

  it("moves every client from one person to another", async () => {
    vi.mocked(prisma.user.findUnique).mockImplementation(async (query) => {
      const id = (query as { where: { id: string } }).where.id;
      if (id === "from") {
        return { id, name: "HALIMA.IBRAHIM", email: "halima.adan@cargokingexp.co.ke", roles: [], clientAssignments: [{ id: "a1", module: "UPDATES", clientKey: "ALL" }] } as never;
      }
      return { id, name: "Other", email: "other@cargokingexp.co.ke", roles: [], clientAssignments: [] } as never;
    });
    await reassignClients(admin, "from", "to");
    expect(prisma.clientAssignment.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { userId: "to" } });
    expect(vi.mocked(writeAudit).mock.calls[0][0].summary).toMatch(/HALIMA.IBRAHIM to Other/);
  });
});
