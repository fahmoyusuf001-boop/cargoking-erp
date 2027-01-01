import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { addDays, nairobiToday } from "../src/lib/dates";
import { previousMonthKey } from "../src/lib/office";
import { doInvoiceSlot, GUARANTEE_SLOT, eirSlot } from "../src/lib/office";
import { makePrincipal, ROLE_PRESETS, permissionsFor } from "../src/lib/permissions";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { sha256 } from "../src/lib/zip-store";
import { demoSeedRefusal } from "../src/lib/bootstrap";
import { SPARE_CATEGORY_SEED, SPARE_PART_TYPE_SEED } from "../src/lib/spares-catalog";
import { demoShippingInvoicePdf } from "../src/lib/demo-shipping-invoice";
import { saveUpdateFile } from "../src/server/office-store";
import { createExtra, decidePayment, recordDoPaid, saveContainerReturn, saveDoStatus, saveStatement, submitDoPayment, submitExtra } from "../src/server/flow-store";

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
  async function user(email: string, name: string, role: string, active = true, specify?: string) {
    const created = await prisma.user.create({
      data: { email, name, passwordHash, active, requestedRoleKey: role, requestedRoleOther: specify ?? null },
    });
    await prisma.userRole.create({ data: { userId: created.id, roleId: roles.get(role)! } });
    return created;
  }
  const owner = await user("amina.owner@demo.cargoking.test", "Amina Yusuf (DEMO Admin)", "OWNER");
  const updates = await user("updates.team@demo.cargoking.test", "Peter Otieno (DEMO Updates)", "UPDATES");
  await prisma.user.update({ where: { id: updates.id }, data: { updatesEditor: true } });
  const delivery = await user("do.team@demo.cargoking.test", "Hassan Ali (DEMO Delivery)", "DELIVERY");
  const accounts = await user("wanjiku.accounts@demo.cargoking.test", "Wanjiku Otieno (DEMO Accounts)", "ACCOUNTANT");
  const empty = await user("empty.team@demo.cargoking.test", "Grace Mwangi (DEMO Empty)", "EMPTY");
  const fleet = await user("reene.fleet@demo.cargoking.test", "Reene Wanjiku (DEMO Fleet)", "TRANSPORT_CLERK");
  await prisma.user.update({ where: { id: fleet.id }, data: { ownFleetAllocator: true } });
  await user("pending.signup@demo.cargoking.test", "Temporary Clerk (DEMO)", "OTHER", false, "Temporary clerk");
  await prisma.setting.create({ data: { key: "app", value: DEFAULT_SETTINGS } });
  await prisma.tripRate.create({ data: { name: "Nairobi", nameKey: "nairobi", amount: 145000, active: true } });
  await prisma.tripRate.create({ data: { name: "Athi River", nameKey: "athi river", amount: 95000, active: true } });
  await prisma.tripRate.create({ data: { name: "Eldoret", nameKey: "eldoret", amount: 220000, active: true } });
  const { DEFAULT_DRIVER_MILEAGE_LOCKS } = await import("../src/lib/driver-mileage");
  await prisma.driverMileageLock.createMany({ data: DEFAULT_DRIVER_MILEAGE_LOCKS, skipDuplicates: true });
  await prisma.truck.createMany({
    data: [
      { registration: "KDA100A", truckType: "Flatbed", ownFleet: false, ownerCompany: "OTHER", ownerName: "BULLE CKING", ownerOther: "BULLE CKING", truckCompany: "BULLE CKING", transporterName: "BULLE CKING", ownerPhone: "0700000001", status: "AVAILABLE", demo: true },
      { registration: "KDA200B", truckType: "Skeleton", ownFleet: true, ownerCompany: "CARGOKING", ownerName: "CARGOKING EXPRESS LTD", truckCompany: "CARGOKING EXPRESS LTD", transporterName: "CARGOKING EXPRESS LTD", ownerPhone: "0700000002", status: "AVAILABLE", demo: true },
      { registration: "KDA300C", truckType: "Flatbed", ownFleet: false, ownerCompany: "OTHER", ownerName: "ANZAL(CKING)", ownerOther: "ANZAL(CKING)", truckCompany: "ANZAL(CKING)", transporterName: "ANZAL(CKING)", ownerPhone: "0700000003", status: "AVAILABLE", demo: true },
      { registration: "KDA400D", truckType: "Skeleton", ownFleet: false, ownerCompany: "OTHER", ownerName: "YUSUF ABDULLAHI NEXUS", ownerOther: "YUSUF ABDULLAHI NEXUS", truckCompany: "YUSUF ABDULLAHI NEXUS", transporterName: "YUSUF ABDULLAHI NEXUS", ownerPhone: "0700000004", status: "AVAILABLE", demo: true },
      { registration: "KDA500E", truckType: "Flatbed", ownFleet: false, ownerCompany: "OTHER", ownerName: "MERYAM/CKING", ownerOther: "MERYAM/CKING", truckCompany: "MERYAM/CKING", transporterName: "MERYAM/CKING", ownerPhone: "0700000005", status: "AVAILABLE", demo: true },
      { registration: "KDA600F", truckType: "Skeleton", ownFleet: false, ownerCompany: "OTHER", ownerName: "BULLE/CKING", ownerOther: "BULLE/CKING", truckCompany: "BULLE/CKING", transporterName: "BULLE/CKING", ownerPhone: "0700000006", status: "AVAILABLE", demo: true },
      { registration: "KDA700G", truckType: "Flatbed", ownFleet: false, ownerCompany: "OTHER", ownerName: "YUSSUF J. ABDI", ownerOther: "YUSSUF J. ABDI", truckCompany: "YUSSUF J. ABDI", transporterName: "YUSSUF J. ABDI", ownerPhone: "0700000007", status: "AVAILABLE", demo: true },
    ],
  });

  const today = nairobiToday();
  const accountsUser = makePrincipal(["ACCOUNTANT"], { id: accounts.id, name: accounts.name });

  async function attach(blId: string, slot: string, name: string, module: "ACCOUNTS" | "DELIVERY" | "EMPTY", financial: boolean, userId: string, version = 1, superseded = false, bytes?: Buffer) {
    const payload = bytes ?? Buffer.from(name);
    const stored = await prisma.storedFile.create({
      data: { bytes: payload, mimeType: "application/pdf", sizeBytes: payload.length, sha256: sha256(payload), fileName: name, uploadedById: userId },
    });
    await prisma.attachment.create({
      data: { blId, slotKey: slot, module, financial, fileName: name, storedFileId: stored.id, mimeType: "application/pdf", sizeBytes: payload.length, version, superseded, uploadedById: userId },
    });
  }

  async function shippingInvoice(blNumber: string, currency: "USD" | "KSH", freight: number, deposit: number | null, total: number) {
    return demoShippingInvoicePdf({
      blNumber,
      currency,
      lines: [{ label: "Ocean freight and local charges", amount: freight }],
      deposit,
      total,
    });
  }

  async function file(input: Parameters<typeof saveUpdateFile>[0]) {
    const gate = input.gateInDate || null;
    const containers = (input.containers || []).map((line) => ({
      ...line,
      kind: line.kind || "GENERAL",
      weightKg: line.weightKg ?? 26800,
      gatedInDate: line.gatedInDate || gate || undefined,
      dischargeDate: line.dischargeDate || gate || undefined,
    }));
    const saved = await saveUpdateFile({
      finalDestinationTown: "NAIROBI",
      goodsDescription: "DEMO cargo",
      dangerousCargo: "no",
      dischargeStatus: gate && input.cargoType === "CONTAINERIZED" ? "DISCHARGED" : input.dischargeStatus,
      dischargedCount: gate && input.cargoType === "CONTAINERIZED" ? containers.length : input.dischargedCount,
      ...input,
      containers,
      demo: true,
    }, undefined, updates.id);
    if (gate) {
      const when = new Date(`${gate}T12:00:00.000Z`);
      await prisma.billOfLading.update({ where: { id: saved.id }, data: { gateInDate: when, arrivalDate: when, dischargeDate: when, dischargeConfirmed: true, gateConfirmed: true } });
      if (input.cargoType !== "LOOSE") {
        await prisma.container.updateMany({ where: { blId: saved.id }, data: { gatedInDate: when, dischargeDate: when, gateConfirmed: true, dischargeConfirmed: true } });
      }
    }
    return saved;
  }

  await file({ blNumber: "DEMOBL-WAIT", consigneeName: "DEMO Northline Commodities", client: "KAISH", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -6), eta: today, gateInDate: null, containers: [{ size: "40FT", number: "DMOU1000001" }, { size: "40FT", number: "DMOU1000002" }], weightKg: null, cbm: null });
  await file({ blNumber: "DEMOBL-C20", consigneeName: "DEMO Ridge Plant Co", client: "ORIENT", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -1), eta: addDays(today, 12), gateInDate: null, containers: [{ size: "20FT", number: "DMOU2000001" }, { size: "20FT", number: "DMOU2000002" }, { size: "20FT", number: "DMOU2000003" }], weightKg: null, cbm: null });
  await file({ blNumber: "DEMOBL-LOOSE-WAIT", consigneeName: "DEMO Savanna Steel", client: "SUMMER", cargoType: "LOOSE", dateReceived: today, eta: today, gateInDate: null, containers: [], weightKg: 9000, cbm: 12 });

  const urgent = await file({ blNumber: "DEMOBL-URGENT", consigneeName: "DEMO Coastline Mills", client: "SMART", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -5), eta: addDays(today, -4), gateInDate: addDays(today, -3), containers: [{ size: "40FT", number: "DMOU4000001" }], weightKg: null, cbm: null });
  const fresh = await file({ blNumber: "DEMOBL-FRESH", consigneeName: "DEMO Harbour Mills", client: "BASHIR", cargoType: "CONTAINERIZED", dateReceived: today, eta: addDays(today, -1), gateInDate: today, containers: [{ size: "20FT", number: "DMOU5000001" }], weightKg: null, cbm: null });
  await attach(fresh.id, doInvoiceSlot(), "DEMO-shipping-fresh.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-FRESH", "USD", 80, 20, 100));

  const review = await file({ blNumber: "DEMOBL-REVIEW", consigneeName: "DEMO Inland Grain", client: "SUMMER", cargoType: "LOOSE", dateReceived: addDays(today, -4), eta: addDays(today, -2), gateInDate: addDays(today, -1), containers: [], weightKg: 4200, cbm: 8.5 });
  await attach(review.id, doInvoiceSlot(), "DEMO-shipping-review.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-REVIEW", "USD", 100, 20, 120));
  await submitDoPayment(delivery.id, review.id, 80, "USD", true);

  const rejected = await file({ blNumber: "DEMOBL-REJECT", consigneeName: "DEMO Port Traders", client: "BASHIR", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -6), eta: addDays(today, -3), gateInDate: addDays(today, -2), containers: [{ size: "40FT", number: "DMOU6000001" }], weightKg: null, cbm: null });
  await attach(rejected.id, doInvoiceSlot(), "DEMO-shipping-reject.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-REJECT", "KSH", 25000, null, 25000));
  await submitDoPayment(delivery.id, rejected.id, 25000, "KSH");
  const rejectedPay = await prisma.paymentRequest.findFirst({ where: { blId: rejected.id, kind: "DO" } });
  await decidePayment(accounts.id, rejectedPay!.id, "reject", "Invoice does not match the amount");

  const open = await file({ blNumber: "DEMOBL-OPEN", consigneeName: "DEMO Coastline Mills", client: "KAISH", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -8), eta: addDays(today, -7), gateInDate: addDays(today, -6), containers: [{ size: "40FT", number: "DMOU7000001" }, { size: "20FT", number: "DMOU7000002" }], weightKg: null, cbm: null });
  await attach(open.id, doInvoiceSlot(), "DEMO-shipping-open.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-OPEN", "USD", 100, 20, 120));
  await submitDoPayment(delivery.id, open.id, 100, "USD");
  const openPay = await prisma.paymentRequest.findFirst({ where: { blId: open.id, kind: "DO" } });
  await decidePayment(accounts.id, openPay!.id, "approve", "");
  await attach(open.id, GUARANTEE_SLOT, "DEMO-guarantee.pdf", "DELIVERY", false, delivery.id);
  await attach(open.id, "do:pop", "DEMO-pop-open.pdf", "DELIVERY", true, delivery.id);
  await recordDoPaid({ id: delivery.id, name: delivery.name }, open.id, 100, `${today}T10:00`);
  await saveDoStatus({ id: delivery.id, name: delivery.name }, open.id, { paid: true, lodged: false, telex: "yes", telexConfirmedBy: "Hassan Ali", doExpiry: addDays(today, 1), guaranteeExpiry: addDays(today, -1), depositAnswer: "no" });
  const extraId = await createExtra(delivery.id, open.id, "DETENTION", "", 15000, "KSH");
  await attach(open.id, doInvoiceSlot(extraId), "DEMO-detention.pdf", "DELIVERY", true, delivery.id);
  await submitExtra(delivery.id, extraId);

  const late = await file({ blNumber: "DEMOBL-LATE", consigneeName: "DEMO Ridge Plant Co", client: "ORIENT", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -12), eta: addDays(today, -10), gateInDate: addDays(today, -9), containers: [{ size: "40FT", number: "DMOU8000001" }], weightKg: null, cbm: null });
  await attach(late.id, doInvoiceSlot(), "DEMO-shipping-late.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-LATE", "KSH", 64000, null, 64000));
  await submitDoPayment(delivery.id, late.id, 64000, "KSH");
  const latePay = await prisma.paymentRequest.findFirst({ where: { blId: late.id, kind: "DO" } });
  await decidePayment(accounts.id, latePay!.id, "approve", "");
  await attach(late.id, "do:pop", "DEMO-pop-late.pdf", "DELIVERY", true, delivery.id);
  await recordDoPaid({ id: delivery.id, name: delivery.name }, late.id, 64000, `${today}T10:00`);

  const back = await file({ blNumber: "DEMOBL-BACK", consigneeName: "DEMO Northline Commodities", client: "SMART", cargoType: "CONTAINERIZED", dateReceived: addDays(today, -16), eta: addDays(today, -14), gateInDate: addDays(today, -12), containers: [{ size: "40FT", number: "DMOU9000001" }], weightKg: null, cbm: null });
  await attach(back.id, doInvoiceSlot(), "DEMO-shipping-v1.pdf", "DELIVERY", true, delivery.id, 1, true, await shippingInvoice("DEMOBL-BACK", "KSH", 85000, null, 85000));
  await attach(back.id, doInvoiceSlot(), "DEMO-shipping.pdf", "DELIVERY", true, delivery.id, 2, false, await shippingInvoice("DEMOBL-BACK", "KSH", 90000, null, 90000));
  await submitDoPayment(delivery.id, back.id, 90000, "KSH");
  const backPay = await prisma.paymentRequest.findFirst({ where: { blId: back.id, kind: "DO" } });
  await decidePayment(owner.id, backPay!.id, "approve", "");
  await attach(back.id, "do:pop", "DEMO-pop-back.pdf", "DELIVERY", true, delivery.id);
  await recordDoPaid({ id: delivery.id, name: delivery.name }, back.id, 90000, `${today}T10:00`);
  const backBox = await prisma.container.findFirst({ where: { blId: back.id } });
  await attach(back.id, eirSlot(backBox!.id), "DEMO-eir.pdf", "EMPTY", false, empty.id);
  await saveContainerReturn(empty.id, backBox!.id, { dateReturned: addDays(today, -2), confirmedBy: "Grace Mwangi", depot: "DEMO Mombasa Depot", dropConfirmed: true });
  await attach(back.id, "invoice:portCfs", "DEMO-port.pdf", "ACCOUNTS", true, accounts.id);
  await saveStatement(accountsUser, back.id, { portCfs: 22000, kraFacilitation: 1500, operations: 800, transportation: 45000, destination: "NAIROBI", extraTransport: 0, entryNumber: "ENT-1001", other: [{ description: "Waiting charge", amount: 1500 }] });
  const billed = await createExtra(delivery.id, back.id, "GUARANTEE_VALIDATION", "", 4000, "KSH");
  await attach(back.id, doInvoiceSlot(billed), "DEMO-validation.pdf", "DELIVERY", true, delivery.id);
  await submitExtra(delivery.id, billed);
  await decidePayment(accounts.id, billed, "approve", "");

  const loose = await file({ blNumber: "DEMOBL-LOOSE", consigneeName: "DEMO Harbour Mills", client: "OTHER", clientOther: "DEMO Depot Co", cargoType: "LOOSE", dateReceived: addDays(today, -9), eta: addDays(today, -7), gateInDate: addDays(today, -4), containers: [], weightKg: 18500, cbm: 22.4 });
  await attach(loose.id, doInvoiceSlot(), "DEMO-shipping-loose.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-LOOSE", "KSH", 12000, null, 12000));
  await submitDoPayment(delivery.id, loose.id, 12000, "KSH");
  const loosePay = await prisma.paymentRequest.findFirst({ where: { blId: loose.id, kind: "DO" } });
  await decidePayment(accounts.id, loosePay!.id, "approve", "");
  await attach(loose.id, "do:pop", "DEMO-pop-loose.pdf", "DELIVERY", true, delivery.id);
  await recordDoPaid({ id: delivery.id, name: delivery.name }, loose.id, 12000, `${today}T10:00`);
  await attach(loose.id, "invoice:portCfs", "DEMO-port-loose.pdf", "ACCOUNTS", true, accounts.id);
  await saveStatement(accountsUser, loose.id, { portCfs: 45000, kraFacilitation: 0, operations: 0, transportation: 60000, destination: "NAIROBI", extraTransport: 0, entryNumber: "ENT-2002", other: [] });

  const oldMonth = `${previousMonthKey(today)}-15`;
  const old = await file({ blNumber: "DEMOBL-OLD", consigneeName: "DEMO Savanna Steel", client: "KAISH", cargoType: "CONTAINERIZED", dateReceived: addDays(oldMonth, -3), eta: addDays(oldMonth, -1), gateInDate: oldMonth, containers: [{ size: "20FT", number: "DMOU1100001" }], weightKg: null, cbm: null });
  await attach(old.id, doInvoiceSlot(), "DEMO-shipping-old.pdf", "DELIVERY", true, delivery.id, 1, false, await shippingInvoice("DEMOBL-OLD", "KSH", 18000, null, 18000));
  await submitDoPayment(delivery.id, old.id, 18000, "KSH");
  const oldPay = await prisma.paymentRequest.findFirst({ where: { blId: old.id, kind: "DO" } });
  await decidePayment(accounts.id, oldPay!.id, "approve", "");
  await attach(old.id, "do:pop", "DEMO-pop-old.pdf", "DELIVERY", true, delivery.id);
  await recordDoPaid({ id: delivery.id, name: delivery.name }, old.id, 18000, `${today}T10:00`);

  async function ownFleetFile(input: {
    blNumber: string;
    container: string;
    destination: string;
    weightKg: number | null;
    client: string;
    entry?: boolean;
    issued?: boolean;
    reserved?: boolean;
    station?: string | null;
  }) {
    const saved = await file({
      blNumber: input.blNumber,
      consigneeName: "DEMO Inland Mills",
      client: input.client,
      cargoType: "CONTAINERIZED",
      dateReceived: addDays(today, -4),
      eta: addDays(today, -3),
      gateInDate: addDays(today, -2),
      containers: [{ size: "40FT", number: input.container, weightKg: input.weightKg ?? 18000 }],
      weightKg: null,
      cbm: null,
      finalDestinationTown: input.destination === "ATHI RIVER" ? "ATHI RIVER" : "NAIROBI",
    });
    await prisma.billOfLading.update({
      where: { id: saved.id },
      data: {
        finalDestinationTown: input.destination,
        entryStatus: input.entry ? "REGISTERED" : null,
        officeEntryNumber: input.entry ? `26MBAIM4068908${input.container.slice(-3)}` : null,
        entryRegisteredAt: input.entry ? new Date("2026-12-31T08:00:00.000Z") : null,
        entryStation: input.entry ? (input.station === undefined ? "MCT" : input.station) : null,
      },
    });
    if (input.weightKg == null) {
      await prisma.container.updateMany({ where: { blId: saved.id }, data: { weightKg: null } });
    } else {
      await prisma.container.updateMany({ where: { blId: saved.id }, data: { weightKg: input.weightKg } });
    }
    if (input.issued) {
      await prisma.doRecord.upsert({
        where: { blId: saved.id },
        create: { blId: saved.id, issued: true, issuedAt: new Date(`${addDays(today, -1)}T09:00:00.000Z`), issuedByName: "Hassan Ali" },
        update: { issued: true, issuedAt: new Date(`${addDays(today, -1)}T09:00:00.000Z`), issuedByName: "Hassan Ali" },
      });
    }
    if (input.reserved) {
      const box = await prisma.container.findFirst({ where: { blId: saved.id } });
      if (box) await prisma.ownFleetReservation.create({ data: { containerId: box.id, reservedById: fleet.id } });
    }
    return saved;
  }

  await ownFleetFile({ blNumber: "DEMOBL-CK-READY", container: "DMOU2100001", destination: "ICD NAIROBI", weightKg: 18400, client: "KAISH", entry: true, issued: true, station: "FOC" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-LIGHT", container: "DMOU2100002", destination: "EMBAKASI", weightKg: 16200, client: "SMART", entry: true, issued: true, reserved: true, station: "MCT" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-HEAVY", container: "DMOU2100003", destination: "NAIROBI", weightKg: 28600, client: "ORIENT", entry: true, issued: true, station: "MCT" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-ATHI", container: "DMOU2100004", destination: "ATHI RIVER ICD", weightKg: 31200, client: "SUMMER", entry: true, issued: true, station: "PORT" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-ENTRY", container: "DMOU2100005", destination: "NAIROBI", weightKg: 19800, client: "BASHIR", entry: true, issued: false, station: "AUT" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-NOWT", container: "DMOU2100006", destination: "NAIROBI", weightKg: null, client: "KAISH", entry: true, issued: true, station: "ICD" });
  await ownFleetFile({ blNumber: "DEMOBL-CK-MSA", container: "DMOU2100007", destination: "MOMBASA", weightKg: 17000, client: "SMART", entry: true, issued: true, station: "MCT" });

  const sparesRole = await prisma.role.upsert({
    where: { key: "SPARES_CLERK" },
    update: { name: "Spares Clerk", description: "AYG AUTO SPARES clerk" },
    create: { key: "SPARES_CLERK", name: "Spares Clerk", description: "AYG AUTO SPARES clerk", system: true },
  });
  await user("super.admin@demo.cargoking.test", "DEMO Super Admin", "SUPER_ADMIN");
  const sparesClerk = await user("spares.clerk@demo.cargoking.test", "DEMO AYG Spares Clerk", "OTHER");
  await prisma.userRole.deleteMany({ where: { userId: sparesClerk.id } });
  await prisma.userRole.create({ data: { userId: sparesClerk.id, roleId: sparesRole.id } });
  const sparesManager = await user("spares.manager@demo.cargoking.test", "DEMO AYG Spares Manager", "OTHER");
  await prisma.user.update({ where: { id: sparesManager.id }, data: { sparesManager: true } });
  const jobClerkRole = await prisma.role.upsert({
    where: { key: "JOB_CARD_CLERK" },
    update: { name: "Job card clerk", description: "AYG AUTO SPARES job cards" },
    create: { key: "JOB_CARD_CLERK", name: "Job card clerk", description: "AYG AUTO SPARES job cards", system: true },
  });
  const jobClerk = await user("jobcard.clerk@demo.cargoking.test", "DEMO AYG Job Card Clerk", "OTHER");
  await prisma.userRole.deleteMany({ where: { userId: jobClerk.id } });
  await prisma.userRole.create({ data: { userId: jobClerk.id, roleId: jobClerkRole.id } });
  await prisma.user.update({ where: { id: jobClerk.id }, data: { jobCardClerk: true } });
  const jobClerkTwo = await user("jobcard.clerk2@demo.cargoking.test", "DEMO AYG Job Card Clerk 2", "OTHER");
  await prisma.userRole.deleteMany({ where: { userId: jobClerkTwo.id } });
  await prisma.userRole.create({ data: { userId: jobClerkTwo.id, roleId: jobClerkRole.id } });
  await prisma.user.update({ where: { id: jobClerkTwo.id }, data: { jobCardClerk: true } });
  await prisma.driver.create({ data: { name: "DEMO Job Driver", phone: "0711000001", demo: true } });
  const store = await prisma.spareStore.create({ data: { name: "AYG AUTO SPARES", location: "Mazeras" } });
  for (const category of SPARE_CATEGORY_SEED) {
    await prisma.spareCategory.create({ data: { id: category.id, name: category.name, prefix: category.prefix, defaultFits: category.defaultFits } });
    for (const partType of SPARE_PART_TYPE_SEED[category.prefix] || []) {
      await prisma.sparePartType.create({ data: { categoryId: category.id, name: partType.name, aliases: partType.aliases || [] } });
    }
  }
  const filter = await prisma.sparePart.create({ data: { code: "FLT-0012", name: "Oil filter – Mercedes Actros", category: "Filters", categoryId: "sparecat_flt", fits: "PRIME_MOVER", partType: "Oil filter", makeModel: "Mercedes Actros", oemNumbers: ["A0001802609"], aliases: ["kichujio"], compatibleModels: ["Mercedes Actros"], shelfLocation: "A1", unit: "pcs", reorderLevel: 4, costKes: 850, sellPriceKes: 1400, codeLocked: true } });
  const emptyFilter = await prisma.sparePart.create({ data: { code: "FLT-P-0013", name: "Diesel filter – Mercedes Actros", category: "Filters", categoryId: "sparecat_flt", fits: "PRIME_MOVER", partType: "Diesel filter", makeModel: "Mercedes Actros", aliases: ["diesel kichujio"], compatibleModels: ["Mercedes Actros"], shelfLocation: "A2", unit: "pcs", reorderLevel: 2, costKes: 900, sellPriceKes: 1500 } });
  const brake = await prisma.sparePart.create({ data: { code: "BRK-0040", name: "Brake pad – Rear – BPW axle – 220 mm", category: "Brakes", categoryId: "sparecat_brk", fits: "TRAILER", partType: "Brake pad", position: "Rear", makeModel: "BPW axle", sizeSpec: "220 mm", shelfLocation: "B3", unit: "set", reorderLevel: 2, costKes: 4200, sellPriceKes: 6800, pendingSellPriceKes: 7200, pendingPriceById: sparesManager.id, pendingPriceAt: new Date(), codeLocked: true } });
  const tyre = await prisma.sparePart.create({ data: { code: "TYR-0001", name: "Tyre", category: "Tyres & wheels", categoryId: "sparecat_tyr", fits: "BOTH", partType: "Tyre", shelfLocation: "Y1", unit: "pcs", reorderLevel: 1, costKes: 9500, sellPriceKes: 14000, codeLocked: true } });
  const landing = await prisma.sparePart.create({ data: { code: "TRL-T-0001", name: "Landing leg", category: "Trailer twist locks, landing legs & cargo securing", categoryId: "sparecat_trl", fits: "TRAILER", partType: "Landing leg", aliases: ["mguu"], shelfLocation: "T1", unit: "pcs", reorderLevel: 1, costKes: 12000, sellPriceKes: 18000 } });
  const airbag = await prisma.sparePart.create({ data: { code: "SUS-B-0001", name: "Air bag", category: "Suspension (air bags, shocks, bushes, arms, springs)", categoryId: "sparecat_sus", fits: "BOTH", partType: "Air bag", aliases: ["airbag"], shelfLocation: "S2", unit: "pcs", reorderLevel: 1, costKes: 6500, sellPriceKes: 9800 } });
  const unpriced = await prisma.sparePart.create({ data: { code: "FLT-B-0001", name: "Air cleaner – Isuzu FVZ", category: "Filters", categoryId: "sparecat_flt", fits: "BOTH", partType: "Air cleaner", makeModel: "Isuzu FVZ", shelfLocation: "A3", unit: "pcs", reorderLevel: 1, costKes: 1800, sellPriceKes: 0 } });
  await prisma.spareStock.createMany({ data: [{ storeId: store.id, partId: filter.id, qty: 6 }, { storeId: store.id, partId: emptyFilter.id, qty: 0 }, { storeId: store.id, partId: brake.id, qty: 4 }, { storeId: store.id, partId: tyre.id, qty: 3 }, { storeId: store.id, partId: landing.id, qty: 2 }, { storeId: store.id, partId: airbag.id, qty: 2 }, { storeId: store.id, partId: unpriced.id, qty: 4 }] });
  const ckCustomer = await prisma.spareCustomer.create({ data: { name: "DEMO Cargoking Express", balanceKes: 1400 } });
  const outside = await prisma.spareCustomer.create({ data: { name: "DEMO Outside Hauliers", balanceKes: 6800 } });
  const supplier = await prisma.spareSupplier.create({ data: { name: "DEMO Mazeras Parts Ltd", balanceKes: 8500 } });
  const order = await prisma.sparePurchaseOrder.create({
    data: { storeId: store.id, supplierId: supplier.id, createdById: sparesManager.id, status: "ORDERED", lines: { create: [
      { partId: filter.id, qtyOrdered: 10, unitCostKes: 850 },
      { partId: unpriced.id, qtyOrdered: 6, unitCostKes: 1800 },
    ] } },
  });
  const receivedOrder = await prisma.sparePurchaseOrder.create({
    data: {
      storeId: store.id,
      supplierId: supplier.id,
      createdById: sparesManager.id,
      status: "RECEIVED",
      createdAt: new Date("2026-09-10T08:00:00.000Z"),
      lines: { create: [
        { partId: filter.id, qtyOrdered: 20, qtyReceived: 20, unitCostKes: 850 },
        { partId: brake.id, qtyOrdered: 8, qtyReceived: 8, unitCostKes: 4200 },
        { partId: tyre.id, qtyOrdered: 3, qtyReceived: 3, unitCostKes: 9500 },
        { partId: unpriced.id, qtyOrdered: 4, qtyReceived: 4, unitCostKes: 1800 },
      ] },
    },
  });
  await prisma.spareReceipt.create({
    data: {
      orderId: receivedOrder.id,
      storeId: store.id,
      invoiceNumber: "DEMO-INV-SEP",
      receivedById: sparesClerk.id,
      receivedAt: new Date("2026-09-12T08:00:00.000Z"),
      lines: { create: [
        { partId: filter.id, qty: 20, unitCostKes: 850 },
        { partId: brake.id, qty: 8, unitCostKes: 4200 },
        { partId: tyre.id, qty: 3, unitCostKes: 9500 },
        { partId: unpriced.id, qty: 4, unitCostKes: 1800 },
      ] },
    },
  });
  const lastMonthOrder = await prisma.sparePurchaseOrder.create({
    data: {
      storeId: store.id,
      supplierId: supplier.id,
      createdById: sparesManager.id,
      status: "RECEIVED",
      createdAt: new Date("2026-12-04T08:00:00.000Z"),
      lines: { create: { partId: filter.id, qtyOrdered: 6, qtyReceived: 6, unitCostKes: 850 } },
    },
  });
  await prisma.spareReceipt.create({
    data: {
      orderId: lastMonthOrder.id,
      storeId: store.id,
      invoiceNumber: "DEMO-INV-DEC",
      receivedById: sparesClerk.id,
      receivedAt: new Date("2026-12-05T08:00:00.000Z"),
      lines: { create: { partId: filter.id, qty: 6, unitCostKes: 850 } },
    },
  });
  const truck = await prisma.truck.findFirst({ where: { registration: "KDA200B" } });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: ckCustomer.id,
      truckId: truck?.id,
      plate: "KDA200B",
      jobCardNo: "DEMO-JC-100",
      kind: "ISSUE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceNo: "AYG-DEMO-ISSUE",
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date(),
      invoicedAt: new Date(),
      dueDate: new Date(`${addDays(today, 7)}T12:00:00.000Z`),
      lines: { create: { partId: filter.id, qty: 1, unitCostKes: 850, unitPriceKes: 1400 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-CASH",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CASH",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-CASH",
      paidKes: 1400,
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date(),
      invoicedAt: new Date(),
      lines: { create: { partId: filter.id, qty: 1, unitCostKes: 850, unitPriceKes: 1400 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-MPESA",
      kind: "SALE",
      status: "APPROVED",
      payMode: "MPESA",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-MPESA",
      mpesaCode: "DEMOMPESA1",
      paidKes: 6800,
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-12-15T09:00:00.000Z"),
      invoicedAt: new Date("2026-12-15T09:10:00.000Z"),
      lines: { create: { partId: brake.id, qty: 1, unitCostKes: 4200, unitPriceKes: 6800 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-AGE7",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-AGE7",
      creditTerm: "2D",
      dueDate: new Date("2026-12-28T12:00:00.000Z"),
      creditRequestedById: sparesClerk.id,
      creditApprovedById: sparesManager.id,
      creditApprovedAt: new Date("2026-12-26T09:00:00.000Z"),
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-12-26T08:00:00.000Z"),
      invoicedAt: new Date("2026-12-26T09:00:00.000Z"),
      lines: { create: { partId: filter.id, qty: 1, unitCostKes: 850, unitPriceKes: 1400 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: ckCustomer.id,
      truckId: truck?.id,
      plate: "KDA200B",
      jobCardNo: "DEMO-JC-AGE30",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-AGE30",
      creditTerm: "1M",
      dueDate: new Date("2026-11-20T12:00:00.000Z"),
      creditRequestedById: sparesClerk.id,
      creditApprovedById: sparesManager.id,
      creditApprovedAt: new Date("2026-10-20T09:00:00.000Z"),
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-10-20T08:00:00.000Z"),
      invoicedAt: new Date("2026-10-20T09:00:00.000Z"),
      lines: { create: { partId: brake.id, qty: 1, unitCostKes: 4200, unitPriceKes: 6800 } },
    },
  });
  await prisma.sparePayment.create({
    data: { customerId: outside.id, amountKes: 1000, method: "MPESA", reference: "DEMO-PAY", recordedById: sparesManager.id, recordedAt: new Date("2026-12-30T10:00:00.000Z") },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-101",
      kind: "SALE",
      status: "PENDING",
      payMode: "UNSET",
      requestedById: sparesClerk.id,
      lines: { create: { partId: brake.id, qty: 1 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-201",
      kind: "SALE",
      status: "APPROVED",
      payMode: "UNSET",
      invoiceStatus: "AWAITING_PAYMENT",
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date(),
      lines: { create: { partId: brake.id, qty: 1, unitCostKes: 4200, unitPriceKes: 6800 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: ckCustomer.id,
      truckId: truck?.id,
      plate: "KDA200B",
      jobCardNo: "DEMO-JC-202",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceStatus: "CREDIT_PENDING",
      creditTerm: "1W",
      dueDate: new Date("2027-01-08T12:00:00.000Z"),
      creditRequestedById: sparesClerk.id,
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date(),
      lines: { create: { partId: filter.id, qty: 1, unitCostKes: 850, unitPriceKes: 1400 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDG441M",
      jobCardNo: "DEMO-JC-203",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-OVERDUE",
      creditTerm: "2D",
      dueDate: new Date("2026-12-20T12:00:00.000Z"),
      creditRequestedById: sparesClerk.id,
      creditApprovedById: sparesManager.id,
      creditApprovedAt: new Date("2026-12-18T09:00:00.000Z"),
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-12-18T08:00:00.000Z"),
      invoicedAt: new Date("2026-12-18T09:00:00.000Z"),
      lines: { create: { partId: brake.id, qty: 1, unitCostKes: 4200, unitPriceKes: 6800 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: ckCustomer.id,
      truckId: truck?.id,
      plate: "KDA200B",
      jobCardNo: "DEMO-JC-102",
      kind: "ISSUE",
      status: "PENDING",
      payMode: "CREDIT",
      duplicateHold: true,
      requestedById: sparesClerk.id,
      lines: { create: { partId: filter.id, qty: 1 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDB351M",
      jobCardNo: "DEMO-JC-WARN",
      kind: "SALE",
      status: "APPROVED",
      payMode: "CASH",
      invoiceStatus: "INVOICED",
      invoiceNo: "AYG-DEMO-WARN",
      paidKes: 6800,
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-12-02T09:00:00.000Z"),
      invoicedAt: new Date("2026-12-02T09:10:00.000Z"),
      lines: { create: { partId: brake.id, qty: 1, unitCostKes: 4200, unitPriceKes: 6800 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: outside.id,
      plate: "KDB351M",
      jobCardNo: "DEMO-JC-WARN2",
      kind: "SALE",
      status: "PENDING",
      payMode: "UNSET",
      requestedById: sparesClerk.id,
      lines: { create: { partId: brake.id, qty: 1 } },
    },
  });
  await prisma.spareIssue.create({
    data: {
      storeId: store.id,
      customerId: ckCustomer.id,
      truckId: truck?.id,
      plate: "KDA200B",
      jobCardNo: "DEMO-JC-REPEAT",
      kind: "ISSUE",
      status: "APPROVED",
      payMode: "CREDIT",
      invoiceNo: "AYG-DEMO-REPEAT",
      requestedById: sparesClerk.id,
      decidedById: sparesManager.id,
      decidedAt: new Date("2026-12-12T09:00:00.000Z"),
      invoicedAt: new Date("2026-12-12T09:00:00.000Z"),
      lines: { create: { partId: filter.id, qty: 1, unitCostKes: 850, unitPriceKes: 1400 } },
    },
  });
  void order;

  console.log(`Seeded DEMO office for ${today}. Password Demo#2026.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
