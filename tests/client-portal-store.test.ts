import { afterAll, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { makePrincipal } from "@/lib/permissions";
import { approveClientPortal, listClientRelease, signupClient } from "@/server/client-portal";
import { CLIENT_PENDING_MESSAGE } from "@/lib/client-portal";

const stamp = `portal-${Date.now()}`;

describe("client portal store", () => {
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { contains: stamp } } });
    await prisma.billOfLading.deleteMany({ where: { blNumber: { startsWith: stamp } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: "portal-" } } });
    await prisma.consignee.deleteMany({ where: { name: { startsWith: "portal-" } } });
    await prisma.$disconnect();
  });

  it("keeps a new client pending, then shows only the approved scope", async () => {
    const adminRow = await prisma.user.findFirst({ where: { roles: { some: { role: { key: { in: ["OWNER", "SUPER_ADMIN"] } } } }, active: true } });
    if (!adminRow) throw new Error("admin missing");
    const admin = makePrincipal(["OWNER"], { id: adminRow.id, email: adminRow.email, name: adminRow.name });
    const clientA = await prisma.client.create({ data: { name: `${stamp}-A` } });
    const clientB = await prisma.client.create({ data: { name: `${stamp}-B` } });
    const consignee = await prisma.consignee.create({ data: { name: `${stamp}-CON`, aliases: [] } });
    await prisma.billOfLading.create({
      data: {
        blNumber: `${stamp}-A`,
        clientId: clientA.id,
        consigneeId: consignee.id,
        cargoType: "CONTAINERISED",
        containers: { create: [{ number: "PORTALAAA1", size: "40FT", containerType: "GENERAL", dischargeDate: new Date("2026-12-09T12:00:00.000Z") }] },
      },
    });
    await prisma.billOfLading.create({
      data: {
        blNumber: `${stamp}-B`,
        clientId: clientB.id,
        consigneeId: consignee.id,
        cargoType: "CONTAINERISED",
        officeClient: "KAISH",
        containers: { create: [{ number: "PORTALBBB1", size: "40FT", containerType: "GENERAL" }] },
      },
    });

    await signupClient({ name: "Portal Client", email: `${stamp}@example.com`, password: "portal-pass", company: "Northline", follow: "PORTALAAA1" });
    const pending = await prisma.user.findUnique({ where: { email: `${stamp}@example.com` } });
    expect(pending?.active).toBe(false);
    expect(pending?.requestedRoleKey).toBe("CLIENT");
    expect(CLIENT_PENDING_MESSAGE).toMatch(/awaiting approval/);

    await approveClientPortal(admin, pending!.id, [clientA.id], []);
    const approved = await prisma.user.findUnique({ where: { id: pending!.id }, include: { roles: { include: { role: true } }, portalAccess: true } });
    expect(approved?.active).toBe(true);
    expect(approved?.roles.some((row) => row.role.key === "CLIENT")).toBe(true);
    expect(approved?.portalAccess.map((row) => row.clientId)).toEqual([clientA.id]);
    expect(await bcrypt.compare("portal-pass", approved!.passwordHash)).toBe(true);

    const rows = await listClientRelease(makePrincipal(["CLIENT"], { id: approved!.id }), {});
    expect(rows.map((row) => row.container)).toEqual(["PORTALAAA1"]);
    expect(rows.some((row) => row.container === "PORTALBBB1")).toBe(false);
    expect(JSON.stringify(rows)).not.toMatch(/amount|margin|password|note/i);

    await prisma.billOfLading.deleteMany({ where: { blNumber: { startsWith: stamp } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: stamp } } });
    await prisma.consignee.deleteMany({ where: { name: { startsWith: stamp } } });
  });
});
