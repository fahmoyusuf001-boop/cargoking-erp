import { isoDate, nairobiToday } from "@/lib/dates";
import { fuelCargoType, PENDING_CONTAINER_LABEL } from "@/lib/fuel-records";
import { accountingBreakdown, clientLabel, eirSlot, freeDaysForTypes, storageClock } from "@/lib/office";
import { clientBalanceRows, currencyTotals } from "@/lib/monthly-reports";
import { prisma } from "@/lib/prisma";
import { DEFAULT_DROP_DAYS, detentionBill, emptyReturnLabel, netOwed, truckOwnerName } from "@/lib/transport";
import { creditsForBls, listStatements } from "@/server/flow-store";
import { getSettings } from "@/server/queries";
import { monthlyTrips } from "@/server/transport-store";
import { ACTIVE_TRIP } from "@/lib/active-trip";

export type ReportSheet = {
  name: string;
  title: string;
  headers: string[];
  rows: (string | number | null)[][];
  total?: number;
  totalLabel?: string;
  failed?: boolean;
  notes: string;
};

function num(value: { toString(): string } | number | null | undefined): number {
  return Number(value || 0);
}

function money(value: number): string {
  return `KES ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function tripRows(month: string, status: "unpaid" | "paid") {
  const report = await monthlyTrips(month, { status });
  return report;
}

async function carriedUnpaid(monthKey: string) {
  const from = new Date(`${monthKey}-01T00:00:00.000Z`);
  const trips = await prisma.trip.findMany({
    where: { loadingDate: { lt: from }, ...ACTIVE_TRIP },
    include: { bl: { include: { containers: { select: { size: true, containerType: true } } } }, container: true, truck: true, payments: true },
    orderBy: { loadingDate: "asc" },
  });
  return trips.flatMap((trip) => {
    const base = num(trip.baseRate);
    const extra = num(trip.extraTransport);
    const fuel = num(trip.fuelTotal);
    const mileage = trip.driverMileage ? num(trip.driverMileageAmount) : 0;
    const paidAmount = trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0);
    const net = netOwed({ base, extra, fuel, mileage, paid: paidAmount });
    if (paidAmount > 0 && net === 0) return [];
    const plate = trip.truck?.registration || "";
    const trailer = trip.truck?.trailerPlate || "";
    return [{
      owner: truckOwnerName(trip.truck || { transporterName: trip.outsideTransporter }),
      date: isoDate(trip.loadingDate),
      truck: plate ? (trailer ? `${plate} · ${trailer}` : plate) : "—",
      container: trip.cargoType === "LOOSE" ? "Loose Cargo" : (trip.container?.number || "—"),
      bl: trip.bl.blNumber,
      client: clientLabel(trip.bl.officeClient, trip.bl.officeClientOther),
      destination: trip.destinationName,
      net,
      due: isoDate(trip.paymentDue),
    }];
  });
}

export async function collectMonthlyReports(monthKey: string): Promise<{ sheets: ReportSheet[]; summary: { name: string; rows: number; total: string; notes: string }[]; failed: string[] }> {
  const sheets: ReportSheet[] = [];
  const add = async (name: string, build: () => Promise<ReportSheet>) => {
    try {
      sheets.push(await build());
    } catch (error) {
      const message = error instanceof Error ? error.message : "Report failed";
      sheets.push({ name, title: name, headers: ["Error"], rows: [[message]], failed: true, notes: "This report failed. The other reports were still prepared." });
    }
  };

  await add("Monthly trips", async () => {
    const report = await tripRows(monthKey, "unpaid");
    const total = report.rows.reduce((sum, row) => sum + row.net, 0);
    return {
      name: "Monthly trips",
      title: `Monthly trips ${report.from} to ${report.to} (unpaid)`,
      headers: ["Transporter", "Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Destination", "Base rate", "Extra", "Fuel", "Driver Mileage", "Net owed", "Payment due"],
      rows: report.rows.map((row) => [row.owner, row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.destination, row.base, row.extra, row.fuel, row.driverMileageAmount, row.net, row.due]),
      total,
      notes: "Trips loaded in the month that are not fully paid. Total is Net owed.",
    };
  });

  await add("Paid trips", async () => {
    const report = await tripRows(monthKey, "paid");
    const total = report.rows.reduce((sum, row) => sum + row.paidAmount, 0);
    return {
      name: "Paid trips",
      title: `Paid trips ${report.from} to ${report.to}`,
      headers: ["Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Owner", "Destination", "Driver Mileage", "Amount paid", "Paid date", "Mode", "Reference", "Paid by"],
      rows: report.rows.map((row) => [row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.owner, row.destination, row.driverMileageAmount, row.paidAmount, row.paidOn, row.mode, row.reference, row.paidBy]),
      total,
      notes: "Trips loaded in the month that are fully paid. Total is Amount paid.",
    };
  });

  await add("Fuel records", async () => {
    const records = await prisma.fuelRecord.findMany({
      where: { fuelingDate: { startsWith: monthKey } },
      orderBy: [{ fuelingDate: "asc" }, { createdAt: "asc" }],
    });
    const total = records.reduce((sum, row) => sum + num(row.totalCost), 0);
    const litres = records.reduce((sum, row) => sum + num(row.litres), 0);
    const pending = records.filter((row) => row.containerPending).length;
    return {
      name: "Fuel records",
      title: `Fuel records ${monthKey}`,
      headers: ["Fueling Date", "Cargo Type", "Container / BL", "Truck Number", "Truck Company", "Litres", "Litres note", "EPRA Price/L", "Company Discount", "Effective Price/L", "Total Spend", "Linked Trip", "Load Note", "Given By", "Approved By"],
      rows: records.map((row) => [
        row.fuelingDate,
        row.containerPending ? "Pending Container" : fuelCargoType(row.cargoType) === "LOOSE" ? "Loose" : "Containerized",
        row.containerPending ? PENDING_CONTAINER_LABEL : [row.containerNumber, row.blNumber].filter(Boolean).join(" · "),
        row.truckNumber,
        row.truckCompany,
        num(row.litres),
        num(row.additionalLitres) ? `Additional ${num(row.additionalLitres)}` : "",
        num(row.basePumpPricePerLitre || row.pricePerLitre),
        num(row.discountPerLitre) || "—",
        num(row.pricePerLitre),
        num(row.totalCost),
        row.containerPending ? "Pending container" : "",
        row.loadNote || "—",
        row.givenBy,
        row.approvedBy,
      ]),
      total,
      notes: `${litres.toLocaleString("en-KE")} litres; ${pending} still pending container`,
    };
  });

  await add("Unpaid carried over", async () => {
    const rows = await carriedUnpaid(monthKey);
    const total = rows.reduce((sum, row) => sum + row.net, 0);
    return {
      name: "Unpaid carried over",
      title: `Unpaid trips loaded before ${monthKey}`,
      headers: ["Transporter", "Loaded", "Truck", "Container", "BL", "Client", "Destination", "Net owed", "Payment due"],
      rows: rows.map((row) => [row.owner, row.date, row.truck, row.container, row.bl, row.client, row.destination, row.net, row.due]),
      total,
      notes: "Unpaid trips loaded before this month. Total is Net owed.",
    };
  });

  await add("Client balances", async () => {
    const statements = await listStatements();
    const credits = await creditsForBls(statements.rows.map((row) => row.id));
    const paidByBl = new Map<string, number>();
    for (const credit of credits) paidByBl.set(credit.blId, (paidByBl.get(credit.blId) || 0) + credit.amount);
    const statementFacts = statements.rows.map((row) => {
      const total = accountingBreakdown(row.draft).totalKsh + row.extras.reduce((sum, extra) => sum + extra.ksh, 0);
      const received = paidByBl.get(row.id) || 0;
      return { id: row.id, client: row.clientLabel, blNumber: row.blNumber, entryNumber: row.entryNumber || "—", total, received, balance: Math.round((total - received) * 100) / 100 };
    });
    const invoices = await prisma.invoice.findMany({ include: { lines: true, receipts: true, client: true, bl: { select: { id: true, blNumber: true } } }, orderBy: { issuedAt: "desc" } });
    const invoiceFacts = invoices.map((invoice) => {
      const total = invoice.lines.reduce((sum, line) => sum + num(line.amount), 0);
      const received = invoice.receipts.reduce((sum, line) => sum + num(line.amount), 0);
      return { blId: invoice.bl.id, client: invoice.client.name, blNumber: invoice.bl.blNumber, number: invoice.number, status: invoice.status, total, received, balance: Math.round((total - received) * 100) / 100 };
    });
    const rows = clientBalanceRows({ statements: statementFacts, invoices: invoiceFacts });
    const total = rows.reduce((sum, row) => sum + Number(row[5] || 0), 0);
    return {
      name: "Client balances",
      title: "Client balances and outstanding invoices",
      headers: ["Client", "BL", "Entry / Invoice", "Total", "Received", "Balance"],
      rows,
      total,
      notes: "Statement balances, plus outstanding invoices only when that BL has no statement balance.",
    };
  });

  await add("Deposits guarantees", async () => {
    const deposits = await prisma.containerDeposit.findMany({
      where: { refunded: false },
      include: { bl: { select: { blNumber: true, officeClient: true, officeClientOther: true } } },
      orderBy: { paidOn: "asc" },
    });
    const guarantees = await prisma.guarantee.findMany({
      where: { refundStatus: { not: "RECEIVED" } },
      include: { container: true, bl: { select: { blNumber: true, officeClient: true, officeClientOther: true } } },
      orderBy: { expiryDate: "asc" },
    });
    const moneyRows = [
      ...deposits.map((row) => ({ amount: num(row.amount), currency: row.currency || "KES" })),
      ...guarantees.map((row) => ({ amount: num(row.amount), currency: row.currency || "KES" })),
    ];
    return {
      name: "Deposits guarantees",
      title: "Container deposits and guarantees waiting to be refunded or released",
      headers: ["Type", "Client", "BL", "Container / Line", "Amount", "Currency", "Status", "Date"],
      rows: [
        ...deposits.map((row) => ["Deposit", clientLabel(row.bl.officeClient, row.bl.officeClientOther), row.bl.blNumber, row.shippingLine, num(row.amount), row.currency, "Waiting refund", isoDate(row.paidOn)]),
        ...guarantees.map((row) => ["Guarantee", clientLabel(row.bl.officeClient, row.bl.officeClientOther), row.bl.blNumber, row.container.number, num(row.amount), row.currency, row.refundStatus, isoDate(row.expiryDate)]),
      ],
      totalLabel: currencyTotals(moneyRows) || "—",
      notes: "Deposits not refunded and guarantees not released. Totals stay in each currency.",
    };
  });

  await add("Empty returns", async () => {
    const today = nairobiToday();
    const settings = await getSettings();
    const freeDays = settings.emptyDropDays > 0 ? settings.emptyDropDays : DEFAULT_DROP_DAYS;
    const containers = await prisma.container.findMany({
      include: {
        emptyReturn: true,
        trips: { where: ACTIVE_TRIP, orderBy: { loadingDate: "asc" }, take: 1 },
        bl: { select: { blNumber: true, officeClient: true, officeClientOther: true, dangerousCargo: true, gateInDate: true, accounting: { select: { portCfs: true } }, containers: { select: { containerType: true } }, attachments: { select: { slotKey: true, superseded: true, missingNote: true } } } },
      },
      orderBy: { number: "asc" },
    });
    const rows = containers.flatMap((container) => {
      const trip = container.trips[0];
      if (!trip && !container.emptyReturn) return [];
      const returnedOn = isoDate(container.emptyReturn?.dateReturned);
      const inMonth = Boolean(returnedOn && returnedOn.startsWith(monthKey));
      const hasEir = container.bl.attachments.some((file) => file.slotKey === eirSlot(container.id) && !file.superseded && !file.missingNote);
      const returned = Boolean(returnedOn || container.emptyReturn?.dropConfirmed || hasEir);
      if (!inMonth && returned) return [];
      const loadingDate = isoDate(trip?.loadingDate) || "";
      const bill = detentionBill({ size: container.size || "", loadingDate, today, dropped: returned, freeDays });
      const gateIn = isoDate(container.gatedInDate) || isoDate(container.bl.gateInDate);
      const storageFree = freeDaysForTypes([container.containerType], container.bl.dangerousCargo);
      const clock = gateIn ? storageClock(gateIn, returnedOn || today, storageFree) : null;
      const portCfs = num(container.bl.accounting?.portCfs);
      return [[
        clientLabel(container.bl.officeClient, container.bl.officeClientOther),
        container.bl.blNumber,
        container.number,
        returnedOn || "Not returned",
        emptyReturnLabel({ containerId: container.id, eirAttached: hasEir }),
        gateIn || "—",
        storageFree,
        clock ? clock.daysLeft : "—",
        clock?.overdue ? Math.abs(clock.daysLeft) : 0,
        portCfs || "—",
        bill?.days || 0,
        bill?.rate || 0,
        bill?.total || 0,
      ]];
    });
    const detention = rows.reduce((sum, row) => sum + Number(row[12] || 0), 0);
    const storageCharges = rows.reduce((sum, row) => sum + (typeof row[9] === "number" ? row[9] : 0), 0);
    return {
      name: "Empty returns",
      title: `Empty container returns, port storage, and detention charges for ${monthKey}`,
      headers: ["Client", "BL", "Container", "Returned", "Empty return", "Gate in", "Storage free days", "Storage days left", "Storage overdue days", "PORT/CFS charge KES", "Detention days", "Rate USD/day", "Detention USD"],
      rows,
      totalLabel: `Detention USD ${detention.toLocaleString("en-KE")} · PORT/CFS KES ${storageCharges.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      notes: "Returns confirmed in the month, plus containers still out. Storage uses the ERP free-day clock. PORT/CFS is the recorded statement charge, not a new rate.",
    };
  });

  const summary = sheets.map((sheet) => ({
    name: sheet.name,
    rows: sheet.failed ? 0 : sheet.rows.length,
    total: sheet.totalLabel || (sheet.total == null ? "" : money(sheet.total)),
    notes: sheet.notes,
  }));
  return { sheets, summary, failed: sheets.filter((sheet) => sheet.failed).map((sheet) => sheet.name) };
}
