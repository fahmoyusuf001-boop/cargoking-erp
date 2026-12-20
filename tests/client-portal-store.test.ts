import { beforeEach, describe, expect, it, vi } from "vitest";

const users = new Map<string, Record<string, unknown>>();
const files: Record<string, unknown>[] = [];
const access: { userId: string; clientId: string | null; consigneeId: string | null }[] = [];

vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/users", () => ({
  findUserByEmail: vi.fn(async (email: string) => [...users.values()].find((user) => user.email === email) || null),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `user-${users.size + 1}`, active: false, portalSuspended: false, signupRejectReason: null, sessionVersion: 0, roles: [], portalAccess: [], ...data };
        users.set(String(row.id), row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        const row = where.id ? users.get(where.id) : [...users.values()].find((user) => user.email === where.email);
        if (!row) return null;
        return {
          ...row,
          roles: ((row.roles as { roleId: string }[]) || []).map((item) => ({ role: { key: item.roleId === "role-client" ? "CLIENT" : item.roleId } })),
          portalAccess: access.filter((item) => item.userId === row.id),
        };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = users.get(where.id)!;
        const next = { ...row, ...data, sessionVersion: data.sessionVersion ? Number(row.sessionVersion || 0) + 1 : row.sessionVersion };
        users.set(where.id, next);
        return next;
      }),
    },
    role: {
      upsert: vi.fn(async () => ({ id: "role-client", key: "CLIENT" })),
    },
    rolePermission: { upsert: vi.fn(async () => ({})) },
    userRole: { upsert: vi.fn(async ({ create }: { create: { userId: string; roleId: string } }) => {
      const row = users.get(create.userId)!;
      row.roles = [{ roleId: create.roleId }];
      return create;
    }) },
    clientPortalAccess: {
      deleteMany: vi.fn(async ({ where }: { where: { userId: string } }) => {
        for (let index = access.length - 1; index >= 0; index -= 1) if (access[index].userId === where.userId) access.splice(index, 1);
      }),
      createMany: vi.fn(async ({ data }: { data: { userId: string; clientId?: string; consigneeId?: string }[] }) => {
        access.push(...data.map((row) => ({ userId: row.userId, clientId: row.clientId || null, consigneeId: row.consigneeId || null })));
      }),
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) => access.filter((row) => row.userId === where.userId)),
    },
    billOfLading: {
      findMany: vi.fn(async () => files),
    },
  },
}));

import { makePrincipal } from "@/lib/permissions";
import { approveClientPortal, listClientRelease, signupClient } from "@/server/client-portal";

describe("client portal store", () => {
  beforeEach(() => {
    users.clear();
    files.length = 0;
    access.length = 0;
  });

  it("keeps a new client pending, then shows only the approved scope", async () => {
    files.push(
      {
        id: "bl-a",
        blNumber: "PORTAL-A",
        clientId: "client-a",
        consigneeId: "consignee-a",
        officeClient: "KAISH",
        officeClientOther: null,
        dischargeDate: new Date("2026-12-09T12:00:00.000Z"),
        dischargeStatus: "DISCHARGED",
        entryStatus: "REGISTERED",
        officeEntryNumber: "ENT-1",
        client: { name: "Client A" },
        consignee: { name: "Consignee A" },
        containers: [{ number: "PORTALAAA1", dischargeDate: new Date("2026-12-09T12:00:00.000Z") }],
        doRecord: null,
        payments: [],
        attachments: [],
        fieldLoadings: [],
      },
      {
        id: "bl-b",
        blNumber: "PORTAL-B",
        clientId: "client-b",
        consigneeId: "consignee-b",
        officeClient: "KAISH",
        officeClientOther: null,
        dischargeDate: null,
        dischargeStatus: "NONE_DISCHARGED",
        entryStatus: null,
        officeEntryNumber: null,
        client: { name: "Client B" },
        consignee: { name: "Consignee B" },
        containers: [{ number: "PORTALBBB1", dischargeDate: null }],
        doRecord: null,
        payments: [],
        attachments: [],
        fieldLoadings: [],
      },
    );

    await signupClient({ name: "Portal Client", email: "portal@example.com", password: "portal-pass", company: "Northline", follow: "PORTALAAA1" });
    const pending = [...users.values()][0];
    expect(pending.active).toBe(false);
    expect(pending.requestedRoleKey).toBe("CLIENT");

    await approveClientPortal(makePrincipal(["OWNER"], { id: "admin-1" }), String(pending.id), ["client-a"], []);
    const approved = users.get(String(pending.id))!;
    expect(approved.active).toBe(true);
    expect(access).toEqual([{ userId: pending.id, clientId: "client-a", consigneeId: null }]);

    const rows = await listClientRelease(makePrincipal(["CLIENT"], { id: String(pending.id) }), {});
    expect(rows.map((row) => row.container)).toEqual(["PORTALAAA1"]);
    expect(JSON.stringify(rows)).not.toMatch(/amount|margin|password|note/i);
  });
});
