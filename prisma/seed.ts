import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { addDays, nairobiToday } from "../src/lib/dates";
import { ROLE_PRESETS, permissionsFor } from "../src/lib/permissions";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { saveAccounting, saveUpdateFile } from "../src/server/office-store";
import { saveBytes } from "../src/lib/storage";
import { demoSeedRefusal } from "../src/lib/bootstrap";

const prisma = new PrismaClient();

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table.tablename}" RESTART IDENTITY CASCADE`);
  }
}

async function main() {
  const refusal = demoSeedRefusal(process.env);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  await wipe();
  const passwordHash = await bcrypt.hash("Demo#2026", 10);
  for (const preset of ROLE_PRESETS) {
    const role = await prisma.role.create({
      data: { key: preset.key, name: preset.name, description: preset.description, system: true },
    });
    const grants = permissionsFor([preset.key]);
    await prisma.rolePermission.createMany({
      data: Object.entries(grants).map(([module, permission]) => ({
        roleId: role.id,
        module: module as never,
        canView: permission.view,
        canEdit: permission.edit,
      })),
    });
  }
  const roles = new Map((await prisma.role.findMany()).map((role) => [role.key, role.id]));
  async function user(email: string, name: string, role: string) {
    const created = await prisma.user.create({ data: { email, name, passwordHash } });
    await prisma.userRole.create({ data: { userId: created.id, roleId: roles.get(role)! } });
    return created;
  }
  const owner = await user("amina.owner@demo.cargoking.test", "Amina Yusuf (DEMO Owner)", "OWNER");
  await user("updates.team@demo.cargoking.test", "Peter Otieno (DEMO Updates)", "UPDATES");
  await user("wanjiku.accounts@demo.cargoking.test", "Wanjiku Otieno (DEMO Accounts)", "ACCOUNTANT");
  await prisma.setting.create({ data: { key: "app", value: DEFAULT_SETTINGS } });

  const today = nairobiToday();
  await saveUpdateFile({
    demo: true,
    blNumber: "DEMOBL-C40",
    consigneeName: "DEMO Northline Commodities",
    cargoType: "CONTAINERIZED",
    dateReceived: addDays(today, -6),
    eta: addDays(today, -2),
    gateInDate: null,
    containers: [
      { size: "40FT", number: "DMOU1000001" },
      { size: "40FT", number: "DMOU1000002" },
    ],
    weightKg: null,
    cbm: null,
  });
  await saveUpdateFile({
    demo: true,
    blNumber: "DEMOBL-C20",
    consigneeName: "DEMO Ridge Plant Co",
    cargoType: "CONTAINERIZED",
    dateReceived: addDays(today, -1),
    eta: addDays(today, 12),
    gateInDate: null,
    containers: [
      { size: "20FT", number: "DMOU2000001" },
      { size: "20FT", number: "DMOU2000002" },
      { size: "20FT", number: "DMOU2000003" },
    ],
    weightKg: null,
    cbm: null,
  });
  await saveUpdateFile({
    demo: true,
    blNumber: "DEMOBL-LOOSE-WAIT",
    consigneeName: "DEMO Savanna Steel Works",
    cargoType: "LOOSE",
    dateReceived: today,
    eta: today,
    gateInDate: null,
    containers: [],
    weightKg: 9000,
    cbm: 12,
  });
  const usd = await saveUpdateFile({
    demo: true,
    blNumber: "DEMOBL-NAKURU",
    consigneeName: "DEMO Coastline Mills",
    cargoType: "CONTAINERIZED",
    dateReceived: addDays(today, -8),
    eta: addDays(today, -5),
    gateInDate: addDays(today, -1),
    containers: [{ size: "40FT", number: "DMOU3000001" }],
    weightKg: null,
    cbm: null,
  });
  const shippingV1 = await saveBytes(Buffer.from("DEMO shipping invoice version 1"), "DEMO-shipping-v1.pdf");
  const shippingV2 = await saveBytes(Buffer.from("DEMO shipping invoice version 2"), "DEMO-shipping.pdf");
  await prisma.attachment.create({
    data: { blId: usd.id, slotKey: "invoice:shipping", module: "ACCOUNTS", financial: true, fileName: "DEMO-shipping-v1.pdf", storagePath: shippingV1, mimeType: "application/pdf", sizeBytes: 40, version: 1, superseded: true, uploadedById: owner.id },
  });
  await prisma.attachment.create({
    data: { blId: usd.id, slotKey: "invoice:shipping", module: "ACCOUNTS", financial: true, fileName: "DEMO-shipping.pdf", storagePath: shippingV2, mimeType: "application/pdf", sizeBytes: 40, version: 2, superseded: false, uploadedById: owner.id },
  });
  await saveAccounting(usd.id, {
    portCfs: 0,
    shippingAmount: 100,
    shippingCurrency: "USD",
    kraFacilitation: 5000,
    operations: 2000,
    transportation: 80000,
    destination: "NAKURU",
    extraTransport: 25000,
    other: [{ description: "Waiting charge", amount: 1500 }],
  });
  await prisma.accountingSheet.update({ where: { blId: usd.id }, data: { portCfs: 15000 } });
  const loose = await saveUpdateFile({
    demo: true,
    blNumber: "DEMOBL-LOOSE",
    consigneeName: "DEMO Harbour Mills",
    cargoType: "LOOSE",
    dateReceived: addDays(today, -9),
    eta: addDays(today, -7),
    gateInDate: addDays(today, -2),
    containers: [],
    weightKg: 18500,
    cbm: 22.4,
  });
  const portInvoice = await saveBytes(Buffer.from("DEMO port invoice"), "DEMO-port.pdf");
  await prisma.attachment.create({
    data: { blId: loose.id, slotKey: "invoice:portCfs", module: "ACCOUNTS", financial: true, fileName: "DEMO-port.pdf", storagePath: portInvoice, mimeType: "application/pdf", sizeBytes: 28, version: 1, superseded: false, uploadedById: owner.id },
  });
  await saveAccounting(loose.id, {
    portCfs: 45000,
    shippingAmount: 0,
    shippingCurrency: "KSH",
    kraFacilitation: 0,
    operations: 0,
    transportation: 60000,
    destination: "NAIROBI",
    extraTransport: 0,
    other: [],
  });
  console.log(`Seeded DEMO updates and accounting for ${today}.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
