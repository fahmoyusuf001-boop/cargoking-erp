import bcrypt from "bcryptjs";
import { PrismaClient, type Currency } from "@prisma/client";
import { CHART, applyDeposit, buildReports, clientReceipt, depositReceived, disbursementPaid, facilitationPaid, invoiceIssued, openingBalance, tripCostPaid } from "../src/lib/accounts";
import { addDays, nairobiToday, shiftMonth } from "../src/lib/dates";
import { ROLE_PRESETS, permissionsFor } from "../src/lib/permissions";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { slotMeta } from "../src/lib/slots";
import { statementTotal, type StatementModel } from "../src/lib/statement";
import { saveBytes } from "../src/lib/storage";
import { postJournal } from "../src/server/post";
import { loadRecord } from "../src/server/queries";

const prisma = new PrismaClient();
const today = nairobiToday();

function inMonth(day: string) {
  const candidate = `${today.slice(0, 7)}-${day}`;
  return candidate <= today ? candidate : today;
}

function at(iso: string) {
  return new Date(`${iso}T12:00:00.000Z`);
}

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table.tablename}" RESTART IDENTITY CASCADE`);
  }
}

async function attach(blId: string, slot: string, userId: string, label: string) {
  const meta = slotMeta(slot);
  const storagePath = await saveBytes(Buffer.from(`DEMO document ${label}`), `${label}.pdf`);
  await prisma.attachment.create({
    data: {
      blId,
      slotKey: slot,
      module: meta.module,
      financial: meta.financial,
      fileName: `${label}.pdf`,
      storagePath,
      mimeType: "application/pdf",
      sizeBytes: 32,
      version: 1,
      uploadedById: userId,
    },
  });
}

async function main() {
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
  const roleId = new Map((await prisma.role.findMany()).map((role) => [role.key, role.id]));
  async function user(email: string, name: string, role: string) {
    const created = await prisma.user.create({ data: { email, name, passwordHash, phone: "+254700000000" } });
    await prisma.userRole.create({ data: { userId: created.id, roleId: roleId.get(role)! } });
    return created;
  }
  const owner = await user("amina.owner@demo.cargoking.test", "Amina Yusuf (DEMO Owner)", "OWNER");
  const accounts = await user("wanjiku.accounts@demo.cargoking.test", "Wanjiku Otieno (DEMO Accounts)", "ACCOUNTANT");
  const clearing = await user("halima.clearing@demo.cargoking.test", "Halima Noor (DEMO Clearing)", "CLEARING_OFFICER");
  const field = await user("omar.field@demo.cargoking.test", "Omar Said (DEMO Field)", "FIELD");
  const transportUser = await user("kibet.transport@demo.cargoking.test", "Kibet Langat (DEMO Transport)", "TRANSPORT");
  await user("neema.guarantees@demo.cargoking.test", "Neema Kariuki (DEMO Guarantees)", "GUARANTEES");
  await user("leah.readonly@demo.cargoking.test", "Leah Mwangi (DEMO Read-only)", "READ_ONLY");

  await prisma.setting.create({ data: { key: "app", value: DEFAULT_SETTINGS } });
  const destinations: [string, boolean][] = [
    ["Nairobi", false],
    ["Athi River", true],
    ["Bomas", true],
    ["Lunga Lunga", true],
    ["Mombasa", true],
    ["Kisumu", true],
    ["Eldoret", true],
    ["Nakuru", true],
    ["Naivasha", true],
    ["Migori", true],
    ["Meru", true],
    ["Kampala", true],
  ];
  for (const [name, outsideNairobi] of destinations) {
    await prisma.destination.create({ data: { name, outsideNairobi } });
  }
  const line = await prisma.shippingLine.create({ data: { name: "DEMO Ocean Line", freeDays: 4 } });
  await prisma.shippingLine.create({ data: { name: "DEMO Coast Feeder", freeDays: 5 } });
  for (const account of CHART) {
    await prisma.account.create({ data: { code: account.code, name: account.name, type: account.type } });
  }

  const harbour = await prisma.client.create({
    data: { name: "DEMO Harbour Traders Ltd", kraPin: "A000000000H", creditTermsDays: 30, email: "accounts@demo-harbour.test", demo: true },
  });
  const rift = await prisma.client.create({
    data: { name: "DEMO Rift Importers Ltd", kraPin: "A000000000R", creditTermsDays: 21, email: "accounts@demo-rift.test", demo: true },
  });
  const northline = await prisma.consignee.create({ data: { name: "DEMO Northline Commodities", aliases: ["NORTHLINE"], demo: true } });
  const ridge = await prisma.consignee.create({ data: { name: "DEMO Ridge Plant Co", aliases: ["RIDGE"], demo: true } });
  const savanna = await prisma.consignee.create({ data: { name: "DEMO Savanna Steel Works", aliases: ["SAVANNA"], demo: true } });
  const coastline = await prisma.consignee.create({ data: { name: "DEMO Coastline Mills", aliases: ["COASTLINE"], demo: true } });
  await prisma.rateCard.create({
    data: {
      clientId: harbour.id,
      consigneeId: northline.id,
      containerSize: "40",
      commodityGroup: "DEMO STEEL PIPES",
      chargeKind: "ALL_IN",
      basis: "PER_CONTAINER",
      amount: 350000,
      effectiveFrom: at("2026-01-01"),
    },
  });
  await prisma.addonRule.create({
    data: { clientId: harbour.id, consigneeId: ridge.id, name: "RIDGE ADD-ON", basis: "PER_CONTAINER", amount: 15000 },
  });

  const truck = async (registration: string, status: string, insurance: string) =>
    prisma.truck.create({
      data: { registration, truckType: "Flatbed", ownFleet: true, status, insuranceExpiry: at(insurance), inspectionExpiry: at(addDays(today, 40)), demo: true },
    });
  const truckA = await truck("DEMO 001K", "AVAILABLE", addDays(today, 60));
  const truckB = await truck("DEMO 002K", "IN_TRANSIT", addDays(today, 20));
  await truck("DEMO 003K", "LOADING", addDays(today, -3));
  await truck("DEMO 004K", "REPAIR", addDays(today, 90));
  const driverA = await prisma.driver.create({ data: { name: "DEMO Driver Baraka", phone: "+254711000001", licenceExpiry: at(addDays(today, 80)), demo: true } });
  const driverB = await prisma.driver.create({ data: { name: "DEMO Driver Achieng", phone: "+254711000002", licenceExpiry: at(addDays(today, 15)), demo: true } });

  const greenEta = inMonth("02");
  const greenDischarge = addDays(today, -18);
  const green = await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11004",
      clientId: harbour.id,
      consigneeId: northline.id,
      cargoType: "CONTAINERISED",
      shippingLineId: line.id,
      vessel: "DEMO HARBOUR STAR",
      voyage: "044E",
      portOfLoading: "Nhava Sheva",
      cfsOrPort: "DEMO Inland CFS",
      goodsDescription: "DEMO STEEL PIPES",
      commodityGroup: "DEMO STEEL PIPES",
      hsCode: "7304.19",
      eta: at(greenEta),
      arrivalDate: at(greenDischarge),
      pickupOrderDate: at(addDays(greenDischarge, 3)),
      doDate: at(addDays(greenDischarge, 2)),
      stage: "INVOICING",
      allocatedToId: clearing.id,
      freeDays: 4,
      customsValue: 1000000,
      dutyRate: 0.25,
      exciseRate: 0,
      depositRequestedAt: at(addDays(today, -20)),
      facilitationDecision: "ABSORBED",
      profitReviewedAt: new Date(),
      demo: true,
    },
  });
  await prisma.customsCase.create({
    data: {
      blId: green.id,
      idfNumber: "IDF-DEMO-11004",
      idfDate: at(addDays(greenDischarge, -2)),
      icmsRef: "ICMS-DEMO-11004",
      entryNumber: "26DEMO0000004",
      entryDate: at(addDays(greenDischarge, 1)),
      releaseDate: at(addDays(greenDischarge, 2)),
      kebsStatus: "CoC on file",
      dutyPaymentRef: "KRA-DEMO-11004",
      dutyPaidAt: at(addDays(greenDischarge, 1)),
      scanningDone: true,
    },
  });
  const box = async (number: string) =>
    prisma.container.create({
      data: {
        blId: green.id,
        number,
        size: "40",
        containerType: "HC",
        seal: "DEMOSEAL",
        weightKg: 22000,
        status: "DELIVERED",
        station: "DEMO CFS",
        dischargeDate: at(greenDischarge),
        location: "DEMO Inland CFS",
      },
    });
  const boxA = await box("DMOU1100001");
  const boxB = await box("DMOU1100002");
  for (const container of [boxA, boxB]) {
    await prisma.guarantee.create({
      data: {
        blId: green.id,
        containerId: container.id,
        depot: "DEMO Empty Depot",
        guaranteeType: "BANK_GUARANTEE",
        amount: 150000,
        currency: "KES",
        expiryDate: at(addDays(today, 30)),
        expiryVerified: true,
        dropStatus: "CONFIRMED",
        dropDate: at(addDays(greenDischarge, 8)),
        confirmedAt: at(addDays(greenDischarge, 9)),
        refundStatus: "RECEIVED",
        refundAmount: 150000,
        refundAt: at(addDays(today, -2)),
      },
    });
    await attach(green.id, `guarantee_letter:${container.id}`, accounts.id, `guarantee-${container.number}`);
    await attach(green.id, `eir_empty:${container.id}`, transportUser.id, `eir-empty-${container.number}`);
  }
  const trip = async (containerId: string, truckId: string, driverId: string) =>
    prisma.trip.create({
      data: {
        blId: green.id,
        containerId,
        truckId,
        driverId,
        destinationName: "Nairobi",
        outsideNairobi: false,
        deliverySite: "DEMO warehouse, Industrial Area",
        status: "DELIVERED",
        loadingDate: at(addDays(greenDischarge, 3)),
        deliveryDate: at(addDays(greenDischarge, 4)),
        podAttached: true,
      },
    });
  const tripA = await trip(boxA.id, truckA.id, driverA.id);
  const tripB = await trip(boxB.id, truckB.id, driverB.id);
  await attach(green.id, `pod:${tripA.id}`, field.id, "pod-11004-a");
  await attach(green.id, `pod:${tripB.id}`, field.id, "pod-11004-b");
  const charge = async (kind: string, label: string, amount: number, chargeClass: "DISBURSEMENT" | "FEE" | "TRIP_COST", status: "PRICED" | "PAID", tripId?: string) =>
    prisma.chargeLine.create({
      data: {
        blId: green.id,
        tripId,
        kind,
        label,
        amount,
        chargeClass,
        status,
        currency: "KES",
        paidAt: status === "PAID" ? new Date() : null,
        paymentRef: status === "PAID" ? `PAY-${kind}` : null,
        verified: status === "PAID",
      },
    });
  const charges = [
    await charge("IDF_FEE", "IDF fee", 35000, "DISBURSEMENT", "PRICED"),
    await charge("IMPORT_DUTY", "Import duty", 250000, "DISBURSEMENT", "PAID"),
    await charge("EXCISE", "Excise", 0, "DISBURSEMENT", "PRICED"),
    await charge("CUSTOMS_VAT", "Customs VAT", 200000, "DISBURSEMENT", "PRICED"),
    await charge("RDL", "RDL", 20000, "DISBURSEMENT", "PRICED"),
    await charge("VERIFICATION", "Verification", 5000, "DISBURSEMENT", "PRICED"),
    await charge("CFS_HANDLING", "KPA / CFS handling", 45000, "DISBURSEMENT", "PAID"),
    await charge("SHIPPING_LOCAL", "Shipping line local charges", 60000, "DISBURSEMENT", "PAID"),
    await charge("DO_FEE", "DO fee", 15000, "DISBURSEMENT", "PRICED"),
    await charge("TRANSPORT", "Transport Mombasa to Nairobi", 600000, "FEE", "PRICED"),
    await charge("AGENCY", "Agency fee", 100000, "FEE", "PRICED"),
    await charge("FUEL", "Fuel", 40000, "TRIP_COST", "PRICED", tripA.id),
    await charge("DRIVER_ALLOWANCE", "Driver allowance", 8000, "TRIP_COST", "PRICED", tripA.id),
    await charge("TOLLS", "Tolls / weighbridge", 3000, "TRIP_COST", "PRICED", tripA.id),
    await charge("OFFLOADING", "Offloading", 6000, "TRIP_COST", "PRICED", tripB.id),
  ];
  for (const row of charges) {
    if (Number(row.amount) > 0 && row.chargeClass !== "TRIP_COST") await attach(green.id, `charge:${row.id}`, accounts.id, row.kind.toLowerCase());
    if (row.status === "PAID") await attach(green.id, `payment:${row.id}`, accounts.id, `payment-${row.kind.toLowerCase()}`);
  }
  for (const slot of ["bl_copy", "commercial_invoice", "packing_list", "client_instruction", "idf", "coc", "entry", "release_order", "delivery_order", "pickup_order", "gate_pass", "eir_full"]) {
    await attach(green.id, slot, clearing.id, slot);
  }
  await prisma.facilitationEntry.create({
    data: { blId: green.id, amount: 2500, currency: "KES", paidAt: at(addDays(today, -10)), paidTo: "KPA verification", paidById: field.id, stage: "release", reason: "DEMO release queue", approvedById: owner.id, billedToClient: false },
  });
  await prisma.facilitationEntry.create({
    data: { blId: green.id, amount: 1500, currency: "KES", paidAt: at(addDays(today, -8)), paidTo: "CFS", paidById: field.id, stage: "loading", reason: "DEMO loading bay", approvedById: owner.id, billedToClient: false },
  });
  await prisma.deposit.create({
    data: { clientId: harbour.id, blId: green.id, amount: 800000, currency: "KES", fxRate: 1, receivedAt: at(addDays(today, -16)), method: "BANK", reference: "DEMO-DEP-11004" },
  });
  const invoice = await prisma.invoice.create({
    data: {
      number: "CK-INV-2026-0004",
      clientId: harbour.id,
      blId: green.id,
      status: "PAID",
      currency: "KES",
      fxRate: 1,
      issuedAt: at(addDays(today, -5)),
      dueAt: at(addDays(today, 25)),
      lines: {
        create: [
          ...charges.filter((row) => row.chargeClass !== "TRIP_COST" && Number(row.amount) > 0).map((row, index) => ({
            description: row.label,
            lineType: row.chargeClass === "FEE" ? "FEE" : "DISBURSEMENT",
            amount: Number(row.amount),
            chargeLineId: row.id,
            sort: index,
          })),
          { description: "VAT on fees", lineType: "VAT", amount: 112000, sort: 50 },
        ],
      },
    },
  });
  await prisma.receipt.create({
    data: {
      number: "CK-DEP-2026-0004",
      clientId: harbour.id,
      amount: 800000,
      currency: "KES",
      fxRate: 1,
      receivedAt: at(addDays(today, -4)),
      method: "DEPOSIT",
      reference: "Applied deposit",
      allocations: { create: [{ invoiceId: invoice.id, amount: 800000 }] },
    },
  });
  await prisma.receipt.create({
    data: {
      number: "CK-RCT-2026-0004",
      clientId: harbour.id,
      amount: 642000,
      currency: "KES",
      fxRate: 1,
      receivedAt: at(addDays(today, -1)),
      method: "BANK",
      reference: "DEMO-RCT-11004",
      allocations: { create: [{ invoiceId: invoice.id, amount: 642000 }] },
    },
  });

  const redEtaOld = at(addDays(inMonth("12"), -20));
  const red = await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11001",
      clientId: harbour.id,
      consigneeId: coastline.id,
      cargoType: "CONTAINERISED",
      shippingLineId: line.id,
      vessel: "DEMO COAST RUNNER",
      voyage: "018W",
      cfsOrPort: "DEMO Port (KPA)",
      goodsDescription: "DEMO PACKAGING MATERIAL",
      eta: at(inMonth("12")),
      arrivalDate: at(addDays(today, -6)),
      stage: "ARRIVAL",
      allocatedToId: field.id,
      freeDays: 4,
      demo: true,
    },
  });
  await prisma.etaChange.create({ data: { blId: red.id, oldEta: redEtaOld, newEta: at(inMonth("12")), byId: clearing.id } });
  await prisma.customsCase.create({ data: { blId: red.id, entryNumber: "26DEMO0000001", entryDate: at(addDays(today, -1)) } });
  await prisma.container.create({
    data: { blId: red.id, number: "DMOU2200001", size: "40", containerType: "GP", seal: "SEAL1", weightKg: 18000, status: "DISCHARGED", dischargeDate: at(addDays(today, -6)), location: "DEMO Port (KPA)" },
  });
  await attach(red.id, "bl_copy", clearing.id, "bl-11001");

  const loose = await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11002",
      clientId: rift.id,
      consigneeId: savanna.id,
      cargoType: "LOOSE",
      shippingLineId: line.id,
      vessel: "DEMO BREAKBULK",
      voyage: "007",
      cfsOrPort: "DEMO Port (KPA)",
      goodsDescription: "DEMO STEEL COILS",
      eta: at(inMonth("08")),
      arrivalDate: at(addDays(today, -12)),
      pickupOrderDate: at(addDays(today, -8)),
      doDate: at(addDays(today, -9)),
      stage: "TRANSPORT",
      allocatedToId: field.id,
      freeDays: 4,
      demo: true,
    },
  });
  await prisma.customsCase.create({
    data: { blId: loose.id, idfNumber: "IDF-DEMO-11002", entryNumber: "26DEMO0000002", entryDate: at(addDays(today, -10)), releaseDate: at(addDays(today, -9)), kebsStatus: "CoC on file" },
  });
  const coils = await prisma.looseCargoLine.create({
    data: { blId: loose.id, packageType: "Coils", pieces: 40, weightKg: 80000, cbm: 48, marks: "DEMO COILS", trucksPlanned: 2 },
  });
  await prisma.trip.create({
    data: { blId: loose.id, looseLineId: coils.id, truckId: truckA.id, driverId: driverA.id, piecesLoaded: 20, tonnesLoaded: 40, destinationName: "Nairobi", outsideNairobi: false, status: "DELIVERED", loadingDate: at(addDays(today, -6)), deliveryDate: at(addDays(today, -5)), podAttached: true },
  });
  const kisumu = await prisma.trip.create({
    data: { blId: loose.id, looseLineId: coils.id, outsideTransporter: "DEMO Uplands Transport", piecesLoaded: 10, tonnesLoaded: 20, destinationName: "Kisumu", outsideNairobi: true, status: "IN_TRANSIT", loadingDate: at(addDays(today, -1)), deliverySite: "DEMO yard, Kisumu" },
  });
  const extra = await prisma.chargeLine.create({
    data: { blId: loose.id, tripId: kisumu.id, kind: "EXTRA_TRANSPORT", chargeClass: "FEE", label: "KISUMU", amount: 50000, status: "PRICED", currency: "KES" },
  });
  await attach(loose.id, `charge:${extra.id}`, accounts.id, "kisumu-extra");
  await prisma.chargeLine.createMany({
    data: [
      { blId: loose.id, kind: "TRANSPORT", chargeClass: "FEE", label: "TRANSPORT", amount: 250000, status: "PRICED", currency: "KES" },
      { blId: loose.id, kind: "PORT_CHARGES", chargeClass: "DISBURSEMENT", label: "PORT CHARGES", amount: 80000, status: "PRICED", currency: "KES" },
      { blId: loose.id, kind: "AGENCY", chargeClass: "FEE", label: "AGENCY", amount: null, status: "TO_CONFIRM", currency: "KES" },
    ],
  });
  await prisma.facilitationEntry.create({
    data: { blId: loose.id, amount: 20000, currency: "KES", paidAt: new Date(), paidTo: "CFS", paidById: field.id, stage: "loading", reason: "DEMO port tip", approvedById: owner.id, billedToClient: true, billLabel: "PORT TIP" },
  });

  const mixedDischarge = addDays(today, -4);
  const mixed = await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11003",
      clientId: harbour.id,
      consigneeId: ridge.id,
      cargoType: "MIXED",
      shippingLineId: line.id,
      vessel: "DEMO MIXED STAR",
      voyage: "221",
      cfsOrPort: "DEMO Port (KPA)",
      goodsDescription: "DEMO HYDRAULIC EXCAVATORS",
      eta: at(inMonth("18")),
      arrivalDate: at(mixedDischarge),
      stage: "DO_PICKUP",
      allocatedToId: transportUser.id,
      freeDays: 4,
      demo: true,
    },
  });
  await prisma.customsCase.create({ data: { blId: mixed.id, entryNumber: "26DEMO0000003", entryDate: at(addDays(today, -2)), idfNumber: "IDF-DEMO-11003" } });
  const mixedBox = await prisma.container.create({
    data: { blId: mixed.id, number: "DMOU3300001", size: "40", containerType: "HC", status: "DISCHARGED", dischargeDate: at(mixedDischarge), weightKg: 26000 },
  });
  await prisma.looseCargoLine.create({ data: { blId: mixed.id, packageType: "Units", pieces: 2, weightKg: 42000, cbm: 30, marks: "DEMO EXCAVATORS" } });
  await prisma.trip.create({
    data: { blId: mixed.id, containerId: mixedBox.id, outsideTransporter: "DEMO Rift Hauliers", destinationName: "Eldoret", outsideNairobi: true, status: "PLANNED", deliverySite: "DEMO site, Eldoret" },
  });
  await prisma.guarantee.create({ data: { blId: mixed.id, containerId: mixedBox.id, depot: "DEMO Empty Depot", amount: 120000, expiryDate: at(addDays(today, 3)), dropStatus: "PENDING" } });

  await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11005",
      clientId: rift.id,
      consigneeId: savanna.id,
      cargoType: "CONTAINERISED",
      eta: at(`${shiftMonth(today.slice(0, 7), 1)}-05`),
      goodsDescription: "DEMO CERAMIC TILES",
      cfsOrPort: "DEMO Port (KPA)",
      stage: "DOCUMENTS",
      demo: true,
      containers: { create: [{ number: "DMOU4400001", size: "20", containerType: "GP", status: "EXPECTED" }] },
      customs: { create: {} },
    },
  });
  await prisma.billOfLading.create({
    data: {
      blNumber: "DEMOBL11006",
      clientId: harbour.id,
      consigneeId: coastline.id,
      cargoType: "LOOSE",
      eta: at(`${shiftMonth(today.slice(0, 7), -1)}-15`),
      goodsDescription: "DEMO TIMBER PACKS",
      stage: "PRE_ARRIVAL",
      demo: true,
      customs: { create: {} },
    },
  });

  const post = async (memo: string, source: "OPENING" | "DEPOSIT" | "DISBURSEMENT" | "TRIP_COST" | "FACILITATION" | "INVOICE" | "RECEIPT", currency: Currency, fxRate: number, lines: { account: "1000" | "1010" | "1020" | "1100" | "1300" | "2000" | "2200" | "3000" | "4000" | "4010" | "5000" | "5100"; debit: number; credit: number }[], blId?: string) =>
    postJournal({ date: new Date(), memo, currency, fxRate, source, blId, userId: accounts.id, lines });
  await post("DEMO opening balance", "OPENING", "KES", 1, openingBalance(250000, "KES"));
  await post("DEMO USD client deposit", "DEPOSIT", "USD", 129, depositReceived(1000, "BANK", "USD"));
  await prisma.deposit.create({ data: { clientId: harbour.id, amount: 1000, currency: "USD", fxRate: 129, receivedAt: new Date(), method: "BANK", reference: "DEMO-USD-1000" } });
  await post("DEMO deposit DEMOBL11004", "DEPOSIT", "KES", 1, depositReceived(800000, "BANK", "KES"), green.id);
  await post("DEMO disbursements DEMOBL11004", "DISBURSEMENT", "KES", 1, disbursementPaid(630000, "BANK", "KES"), green.id);
  await post("DEMO trip costs DEMOBL11004", "TRIP_COST", "KES", 1, tripCostPaid(57000, "BANK", "KES"), green.id);
  await post("DEMO facilitation DEMOBL11004", "FACILITATION", "KES", 1, facilitationPaid(4000, "MPESA", "KES", false), green.id);
  await post("Invoice CK-INV-2026-0004", "INVOICE", "KES", 1, invoiceIssued({ disbursements: 630000, agency: 100000, transport: 600000, facilitationRecharge: 0, vat: 112000 }), green.id);
  await post("Apply deposit CK-INV-2026-0004", "RECEIPT", "KES", 1, applyDeposit(800000), green.id);
  await post("Receipt DEMO-RCT-11004", "RECEIPT", "KES", 1, clientReceipt(642000, "BANK", "KES"), green.id);

  const lines = [
    { consignee: "DEMO Northline Commodities", entryNumber: "26DEMO0000004", blNumber: "DEMOBL11004", description: "DEMO STEEL PIPES", containerQty: "2X40", amount: 700000, subrows: [] as { label: string; amount: number | null }[] },
    { consignee: "DEMO Savanna Steel Works", entryNumber: "26DEMO0000002", blNumber: "DEMOBL11002", description: "DEMO STEEL COILS", containerQty: "LOOSE", amount: null, subrows: [
      { label: "40 TONS / 40 PCS", amount: null },
      { label: "TRANSPORT", amount: 250000 },
      { label: "PORT CHARGES", amount: 80000 },
      { label: "PORT TIP", amount: 20000 },
      { label: "KISUMU", amount: 50000 },
      { label: "AGENCY", amount: null },
    ] },
    { consignee: "DEMO Ridge Plant Co", entryNumber: "26DEMO0000003", blNumber: "DEMOBL11003", description: "DEMO HYDRAULIC EXCAVATORS", containerQty: "1X40", amount: 400000, subrows: [] as { label: string; amount: number | null }[] },
  ];
  const total = statementTotal(lines.map((line) => ({ ...line, status: line.amount == null ? "NA" : "PRICED", subrows: line.subrows.map((sub) => ({ ...sub, status: sub.amount == null ? "NA" : "PRICED" })) })));
  const current: StatementModel = {
    title: `STATEMENT FROM 01/${today.slice(5, 7)}/${today.slice(0, 4)}`,
    clientName: harbour.name,
    columns: ["CONSIGNEE NAME", "ENTRY NUMBER", "BL NUMBER", "DESCRIPTION", "CNTR SIZE", "AMOUNT"],
    lines,
    total,
    payments: [{ label: "PAYMENTS RECEIVED", amount: 600000 }],
    balance: total - 600000,
    demo: true,
  };
  const previous: StatementModel = {
    ...current,
    lines: current.lines.map((line) => line.blNumber === "DEMOBL11004" ? { ...line, amount: 760000 } : line),
    total: total + 60000,
    payments: [],
    balance: null,
  };
  await prisma.statement.create({
    data: { clientId: harbour.id, number: `ST-${today.slice(0, 7)}`, version: 1, periodStart: at(`${today.slice(0, 7)}-01`), periodEnd: at(today), status: "DRAFT", snapshot: previous, createdById: accounts.id },
  });
  await prisma.statement.create({
    data: { clientId: harbour.id, number: `ST-${today.slice(0, 7)}`, version: 2, periodStart: at(`${today.slice(0, 7)}-01`), periodEnd: at(today), status: "DRAFT", showPayments: true, snapshot: current, createdById: accounts.id },
  });

  const loaded = await loadRecord(green.id);
  if (!loaded?.full.ready) {
    console.error(loaded?.full.missing.map((item) => `${item.key}: ${item.label}`));
    throw new Error("DEMOBL11004 was supposed to pass the ready gate");
  }
  const books = buildReports(
    (await prisma.journalEntry.findMany({ include: { lines: { include: { account: true } } } })).map((entry) => ({
      currency: entry.currency,
      fxRate: Number(entry.fxRate),
      lines: entry.lines.map((lineItem) => ({ account: lineItem.account.code as "1000", debit: Number(lineItem.debit), credit: Number(lineItem.credit) })),
    })),
  );
  if (!books.trialBalance.balanced || !books.balanceSheet.balanced) {
    throw new Error("DEMO books do not balance");
  }
  console.log(`Seeded DEMO data for ${today}. Ready file DEMOBL11004. Trial balance ${books.trialBalance.debit}.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
