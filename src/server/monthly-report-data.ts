import { isoDate, nairobiToday } from "@/lib/dates";
import { fuelCargoType, PENDING_CONTAINER_LABEL } from "@/lib/fuel-records";
import { accountingBreakdown, clientLabel, eirSlot } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { detentionBill, emptyReturnLabel, netOwed, truckOwnerName } from "@/lib/transport";
import { creditsForBls, listStatements } from "@/server/flow-store";
import { monthlyTrips } from "@/server/transport-store";

export type ReportSheet = {
  name: string;
  title: string;
  headers: string[];
  rows: (string | number | null)[][];
  total?: number;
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
    where: { loadingDate: { lt: from } },
    include: { bl: { include: { containers: { select: { size: true, containerType: true } } } }, container: true, truck: true, payments: true },
    orderBy: { loadingDate: "asc" },
  });
  return trips.flatMap((trip) => {
    const base = num(trip.baseRate);
    const extra = num(trip.extraTransport);
    const fuel = num(trip.fuelTotal);
    const paidAmount = trip.payments.reduce((sum, payment) => sum + num(payment.amount), 0);
    const net = netOwed({ base, extra, fuel, paid: paidAmount });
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

export async function collectMonthlyReports(monthKey: string): Promise<{ sheets: ReportSheet[]; summary: { name: string; rows: number; total: string; notes: string }[] }> {
  const sheets: ReportSheet[] = [];
  const add = async (name: string, build: () => Promise<ReportSheet>) => {
    try {
      sheets.push(await build());
    } catch (error) {
      const message = error instanceof Error ? error.message : "Report failed";
      sheets.push({ name, title: name, headers: ["Error"], rows: [[message]], notes: "This report failed. The other reports were still prepared." });
    }
  };

  await add("Monthly trips", async () => {
    const report = await tripRows(monthKey, "unpaid");
    const total = report.rows.reduce((sum, row) => sum + row.net, 0);
    return {
      name: "Monthly trips",
      title: `Monthly trips ${report.from} to ${report.to} (unpaid)`,
      headers: ["Transporter", "Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Destination", "Base rate", "Extra", "Fuel", "Net owed", "Payment due"],
      rows: report.rows.map((row) => [row.owner, row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.destination, row.base, row.extra, row.fuel, row.net, row.due]),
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
      headers: ["Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Owner", "Destination", "Amount paid", "Paid date", "Mode", "Reference", "Paid by"],
      rows: report.rows.map((row) => [row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.owner, row.destination, row.paidAmount, row.paidOn, row.mode, row.reference, row.paidBy]),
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
    const statementRows = statements.rows.flatMap((row) => {
      const total = accountingBreakdown(row.draft).totalKsh + row.extras.reduce((sum, extra) => sum + extra.ksh, 0);
      const paid = paidByBl.get(row.id) || 0;
      const balance = Math.round((total - paid) * 100) / 100;
      if (balance <= 0.5) return [];
      return [[row.clientLabel, row.blNumber, row.entryNumber || "—", total, paid, balance]];
    });
    const invoices = await prisma.invoice.findMany({ include: { lines: true, receipts: true, client: true, bl: { select: { blNumber: true } } }, orderBy: { issuedAt: "desc" } });
    const invoiceRows = invoices.flatMap((invoice) => {
      const total = invoice.lines.reduce((sum, line) => sum + num(line.amount), 0);
      const paid = invoice.receipts.reduce((sum, line) => sum + num(line.amount), 0);
      const balance = Math.round((total - paid) * 100) / 100;
      if (balance <= 0.5) return [];
      return [[invoice.client.name, invoice.bl.blNumber, invoice.number, invoice.status, total, balance]];
    });
    const total = statementRows.reduce((sum, row) => sum + Number(row[5] || 0), 0) + invoiceRows.reduce((sum, row) => sum + Number(row[5] || 0), 0);
    return {
      name: "Client balances",
      title: "Client balances and outstanding invoices",
      headers: ["Client", "BL", "Entry / Invoice", "Status / Total", "Received", "Balance"],
      rows: [
        ...statementRows.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5]]),
        ...invoiceRows.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5]]),
      ],
      total,
      notes: "Statement balances and invoices still outstanding.",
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
    const total = deposits.reduce((sum, row) => sum + num(row.amount), 0) + guarantees.reduce((sum, row) => sum + num(row.amount), 0);
    return {
      name: "Deposits guarantees",
      title: "Container deposits and guarantees waiting to be refunded or released",
      headers: ["Type", "Client", "BL", "Container / Line", "Amount", "Currency", "Status", "Date"],
      rows: [
        ...deposits.map((row) => ["Deposit", clientLabel(row.bl.officeClient, row.bl.officeClientOther), row.bl.blNumber, row.shippingLine, num(row.amount), row.currency, "Waiting refund", isoDate(row.paidOn)]),
        ...guarantees.map((row) => ["Guarantee", clientLabel(row.bl.officeClient, row.bl.officeClientOther), row.bl.blNumber, row.container.number, num(row.amount), row.currency, row.refundStatus, isoDate(row.expiryDate)]),
      ],
      total,
      notes: "Deposits not refunded and guarantees not released.",
    };
  });

  await add("Empty returns", async () => {
    const today = nairobiToday();
    const containers = await prisma.container.findMany({
      include: {
        emptyReturn: true,
        trips: { orderBy: { loadingDate: "asc" }, take: 1 },
        bl: { select: { blNumber: true, officeClient: true, officeClientOther: true, attachments: { select: { slotKey: true, superseded: true, missingNote: true } } } },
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
      const bill = detentionBill({ size: container.size || "", loadingDate, today, dropped: returned, freeDays: 7 });
      return [[
        clientLabel(container.bl.officeClient, container.bl.officeClientOther),
        container.bl.blNumber,
        container.number,
        returnedOn || "Not returned",
        emptyReturnLabel({ containerId: container.id, eirAttached: hasEir }),
        bill?.days || 0,
        bill?.rate || 0,
        bill?.total || 0,
      ]];
    });
    const total = rows.reduce((sum, row) => sum + Number(row[7] || 0), 0);
    return {
      name: "Empty returns",
      title: `Empty container returns and detention charges for ${monthKey}`,
      headers: ["Client", "BL", "Container", "Returned", "Empty return", "Detention days", "Rate USD/day", "Detention USD"],
      rows,
      total,
      notes: "Returns confirmed in the month, plus containers still out and any detention charge.",
    };
  });

  const summary = sheets.map((sheet) => ({
    name: sheet.name,
    rows: sheet.headers[0] === "Error" ? 0 : sheet.rows.length,
    total: sheet.total == null ? "" : sheet.name === "Empty returns" ? `USD ${sheet.total.toLocaleString("en-KE")}` : money(sheet.total),
    notes: sheet.notes,
  }));
  return { sheets, summary };
}
