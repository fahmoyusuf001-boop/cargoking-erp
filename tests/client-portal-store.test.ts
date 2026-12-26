import { beforeEach, describe, expect, it, vi } from "vitest";

const users = new Map<string, Record<string, unknown>>();
const files: Record<string, unknown>[] = [];
const access: { userId: string; mainClientKey: string | null }[] = [];
const mainClients = new Set<string>();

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
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = users.get(where.id);
        users.delete(where.id);
        return row;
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
      createMany: vi.fn(async ({ data }: { data: { userId: string; mainClientKey?: string }[] }) => {
        access.push(...data.map((row) => ({ userId: row.userId, mainClientKey: row.mainClientKey || null })));
      }),
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) => access.filter((row) => row.userId === where.userId)),
    },
    billOfLading: {
      findMany: vi.fn(async () => files),
    },
    portalMainClient: {
      upsert: vi.fn(async ({ where }: { where: { name: string } }) => {
        mainClients.add(where.name);
        return { name: where.name };
      }),
      findMany: vi.fn(async () => [...mainClients].map((name) => ({ name }))),
    },
  },
}));

import { makePrincipal } from "@/lib/permissions";
import { addPortalMainClient, approveClientPortal, deleteClientPortalAccount, listClientRelease, portalScopeChoices, signupClient, updateClientPortalScope } from "@/server/client-portal";

describe("client portal store", () => {
  beforeEach(() => {
    users.clear();
    files.length = 0;
    access.length = 0;
    mainClients.clear();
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
        officeClient: "SMART",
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

    await signupClient({ name: "Portal Client", email: "portal@example.com", password: "portal-pass", company: "Northline" });
    const pending = [...users.values()][0];
    expect(pending.active).toBe(false);
    expect(pending.requestedRoleKey).toBe("CLIENT");
    expect(pending.requestedClients).toBe("Northline");
    expect(pending.clientRequestNote).toBe("Northline");

    await approveClientPortal(makePrincipal(["OWNER"], { id: "admin-1" }), String(pending.id), ["KAISH"]);
    const approved = users.get(String(pending.id))!;
    expect(approved.active).toBe(true);
    expect(access).toEqual([{ userId: pending.id, mainClientKey: "KAISH" }]);

    const rows = await listClientRelease(makePrincipal(["CLIENT"], { id: String(pending.id) }), {});
    expect(rows.map((row) => row.container)).toEqual(["PORTALAAA1"]);
    expect(JSON.stringify(rows)).not.toMatch(/amount|margin|password|note/i);
    const byBl = await listClientRelease(makePrincipal(["CLIENT"], { id: String(pending.id) }), { q: "portal-a" });
    expect(byBl.map((row) => row.blNumber)).toEqual(["PORTAL-A"]);
    const byConsignee = await listClientRelease(makePrincipal(["CLIENT"], { id: String(pending.id) }), { q: "consignee a" });
    expect(byConsignee.map((row) => row.container)).toEqual(["PORTALAAA1"]);

    await updateClientPortalScope(makePrincipal(["OWNER"], { id: "admin-1" }), String(pending.id), ["SMART"]);
    expect(access).toEqual([{ userId: pending.id, mainClientKey: "SMART" }]);
    const narrowed = await listClientRelease(makePrincipal(["CLIENT"], { id: String(pending.id) }), {});
    expect(narrowed.map((row) => row.container)).toEqual(["PORTALBBB1"]);

    await addPortalMainClient(makePrincipal(["SUPER_ADMIN"], { id: "admin-2" }), "  new line ");
    const choices = await portalScopeChoices();
    expect(choices).toContain("KAISH");
    expect(choices).toContain("NEW LINE");
    expect(choices).not.toContain("CARGOKING FILES");
  });

  it("lets an admin delete pending, active, suspended, and rejected client accounts and reuse the email", async () => {
    const admin = makePrincipal(["OWNER"], { id: "admin-1" });
    const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "admin-2" });
    for (const [email, state] of [
      ["pending@example.com", { active: false }],
      ["active@example.com", { active: true, roles: [{ roleId: "role-client" }] }],
      ["suspended@example.com", { active: false, portalSuspended: true, roles: [{ roleId: "role-client" }] }],
      ["rejected@example.com", { active: false, signupRejectReason: "Rejected" }],
    ] as const) {
      users.set(email, { id: email, email, name: email, requestedRoleKey: "CLIENT", sessionVersion: 1, roles: [], ...state });
    }
    await deleteClientPortalAccount(admin, "pending@example.com");
    await deleteClientPortalAccount(superAdmin, "active@example.com");
    await deleteClientPortalAccount(admin, "suspended@example.com");
    await deleteClientPortalAccount(admin, "rejected@example.com");
    expect(users.size).toBe(0);

    await signupClient({ name: "Again", email: "pending@example.com", password: "portal-pass", company: "Northline" });
    expect([...users.values()].some((user) => user.email === "pending@example.com")).toBe(true);
  });

  it("refuses delete from a non-admin or a client, and refuses a staff account", async () => {
    users.set("staff-1", { id: "staff-1", email: "staff@cargokingexp.co.ke", requestedRoleKey: "UPDATES", roles: [{ roleId: "UPDATES" }], active: true });
    users.set("client-1", { id: "client-1", email: "client@example.com", requestedRoleKey: "CLIENT", roles: [{ roleId: "role-client" }], active: true, sessionVersion: 3 });
    await expect(deleteClientPortalAccount(makePrincipal(["UPDATES"], { id: "staff-1" }), "client-1")).rejects.toMatchObject({ status: 403 });
    await expect(deleteClientPortalAccount(makePrincipal(["CLIENT"], { id: "client-1" }), "client-1")).rejects.toMatchObject({ status: 403 });
    await expect(deleteClientPortalAccount(makePrincipal(["OWNER"], { id: "admin-1" }), "staff-1")).rejects.toMatchObject({ status: 403 });
    expect(users.has("staff-1")).toBe(true);
    expect(users.has("client-1")).toBe(true);
  });
});
