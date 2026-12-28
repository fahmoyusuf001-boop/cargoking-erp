import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import { accountingBreakdown, chargeLabel, clientLabel, statementExtra, type AccountingDraft, type CargoChoice } from "@/lib/office";
import type { Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { inProfitPeriod, profitLine, profitOutcome, profitPeriod, profitTotals, type ProfitBill, type ProfitChargeLine, type ProfitClientTotal } from "@/lib/profit";
import { OfficeError } from "@/server/office-store";
import { getSettings } from "@/server/queries";
import { saveUpload } from "@/server/stored-files";

function money(value: { toString(): string } | number | null | undefined): number {
  if (value == null) return 0;
  return Number(value);
}

export function assertProfitAccess(user: Principal | null | undefined): asserts user is Principal {
  if (!isSuperAdmin(user)) throw new OfficeError("You do not have access to this module", 403);
}

export type ProfitReport = {
  client: string;
  clients: string[];
  period: { from: string; to: string; label: string };
  rate: number;
  rows: ProfitBill[];
  totals: ProfitClientTotal[];
  grand: { costKsh: number; chargedKsh: number; profitKsh: number; unbilled: number };
};

function currencyOf(value: string | null | undefined): "USD" | "KSH" {
  return value === "USD" ? "USD" : "KSH";
}

export async function loadProfit(actor: Principal, query: { client?: string; month?: string; from?: string; to?: string }, action: "VIEW" | "EXPORT" = "VIEW"): Promise<ProfitReport> {
  assertProfitAccess(actor);
  const settings = await getSettings();
  const rate = settings.usdToKsh > 0 ? settings.usdToKsh : 135;
  const period = profitPeriod(query);
  const rows = await prisma.billOfLading.findMany({
    where: { payments: { some: { kind: "DO", status: "APPROVED" } } },
    include: {
      consignee: true,
      containers: true,
      accounting: { include: { extras: true } },
      payments: true,
      invoices: { include: { lines: true } },
      profitCharge: true,
      charges: true,
    },
    orderBy: { blNumber: "asc" },
  });
  const tripExtras = await prisma.trip.findMany({ where: { blId: { in: rows.map((bl) => bl.id) }, extraTransport: { gt: 0 }, deletedAt: null }, include: { container: true } });
  const clients = [...new Set(rows.map((bl) => clientLabel(bl.officeClient, bl.officeClientOther) || "—"))].sort();
  const bills: ProfitBill[] = [];
  for (const bl of rows) {
    const gates = bl.containers.map((container) => container.gatedInDate).filter((value): value is Date => Boolean(value)).sort((a, b) => a.getTime() - b.getTime());
    const gate = isoDate(gates[0] || bl.gateInDate);
    const when = gate || isoDate(bl.entryRegisteredAt);
    if (!inProfitPeriod(when, period.from, period.to)) continue;
    const client = clientLabel(bl.officeClient, bl.officeClientOther) || "—";
    const doPay = bl.payments.find((row) => row.kind === "DO" && row.status === "APPROVED");
    const draft: AccountingDraft = {
      cargoType: (bl.cargoType === "LOOSE" ? "LOOSE" : "CONTAINERIZED") as CargoChoice,
      portCfs: money(bl.accounting?.portCfs),
      shippingAmount: doPay ? money(doPay.paidAmount ?? doPay.approvedAmount ?? doPay.amount) : money(bl.accounting?.shippingAmount),
      shippingCurrency: currencyOf(doPay?.currency || bl.accounting?.shippingCurrency),
      kraFacilitation: money(bl.accounting?.kraFacilitation),
      operations: money(bl.accounting?.operations),
      transportation: money(bl.accounting?.transportation),
      destination: bl.accounting?.destination || "NAIROBI",
      extraTransport: money(bl.accounting?.extraTransport),
      other: (bl.accounting?.extras ?? []).map((line) => ({ description: line.description, amount: money(line.amount) })),
      fxRate: rate,
    };
    const breakdown = accountingBreakdown(draft);
    const lines: ProfitChargeLine[] = breakdown.lines
      .map((line) => profitLine(line.label, line.currency, line.original, line.currency === "USD" ? rate : 1))
      .filter((line): line is ProfitChargeLine => Boolean(line));
    for (const extra of bl.payments.filter((row) => statementExtra(row) || (row.kind === "PLUGGING" && money(row.amount) > 0))) {
      const line = profitLine(
        extra.kind === "PLUGGING" ? "Plugging charges (CFS/KPA)" : chargeLabel(extra.kind, extra.chargeType, extra.description),
        currencyOf(extra.currency),
        money(extra.paidAmount ?? extra.approvedAmount ?? extra.amount),
        rate,
      );
      if (line) lines.push(line);
    }
    for (const extra of tripExtras.filter((trip) => trip.blId === bl.id)) {
      const line = profitLine(`Extra transport to ${extra.destinationName} · ${extra.container?.number || "trip"}`, "KSH", Number(extra.extraTransport), 1);
      if (line) lines.push(line);
    }
    for (const charge of bl.charges) {
      const label = charge.label || charge.kind;
      if (lines.some((line) => line.label.toLowerCase() === label.toLowerCase())) continue;
      const line = profitLine(label, charge.currency === "USD" ? "USD" : "KSH", money(charge.amount), money(charge.fxRate) || rate);
      if (line) lines.push(line);
    }
    const costKsh = Math.round(lines.reduce((sum, line) => sum + line.ksh, 0) * 100) / 100;
    let chargedKsh: number | null = null;
    let chargedSource: ProfitBill["chargedSource"] = "none";
    let invoiceRef = bl.profitCharge?.invoiceRef || "";
    const invoiceLines = bl.invoices.flatMap((invoice) => invoice.lines.map((line) => ({ invoice, line })));
    if (invoiceLines.length) {
      chargedKsh = Math.round(invoiceLines.reduce((sum, item) => sum + (item.invoice.currency === "USD" ? money(item.line.amount) * (money(item.invoice.fxRate) || rate) : money(item.line.amount)), 0) * 100) / 100;
      chargedSource = "invoice";
      invoiceRef = bl.invoices.map((invoice) => invoice.number).join(", ");
    } else if (bl.profitCharge) {
      chargedKsh = money(bl.profitCharge.amountKsh);
      chargedSource = "entered";
    }
    const outcome = profitOutcome(costKsh, chargedKsh);
    bills.push({
      id: bl.id,
      blNumber: bl.blNumber,
      client,
      consignee: bl.consignee.name,
      containers: bl.containers.map((container) => `${container.size} ${container.number}`).join(", ") || "—",
      date: when,
      lines,
      costKsh,
      chargedKsh,
      chargedSource,
      invoiceRef,
      hasInvoiceFile: Boolean(bl.profitCharge?.storedFileId),
      profitKsh: outcome.profitKsh,
      margin: outcome.margin,
      notBilled: outcome.notBilled,
    });
  }
  const wanted = (query.client || "ALL").trim();
  const shown = wanted && wanted !== "ALL" ? bills.filter((row) => row.client === wanted || row.client.toUpperCase() === wanted.toUpperCase()) : bills;
  const totals = profitTotals(shown);
  const grand = totals.reduce(
    (sum, row) => ({
      costKsh: Math.round((sum.costKsh + row.costKsh) * 100) / 100,
      chargedKsh: Math.round((sum.chargedKsh + row.chargedKsh) * 100) / 100,
      profitKsh: Math.round((sum.profitKsh + row.profitKsh) * 100) / 100,
      unbilled: sum.unbilled + row.unbilled,
    }),
    { costKsh: 0, chargedKsh: 0, profitKsh: 0, unbilled: 0 },
  );
  await writeAudit({
    userId: actor.id,
    action: action === "EXPORT" ? "EXPORT" : "VIEW",
    entity: "Profit",
    module: "ADMIN",
    moneyRecord: true,
    summary: `${action === "EXPORT" ? "Exported" : "Viewed"} profit and loss for ${wanted || "ALL"} ${period.label}`,
  });
  return { client: wanted || "ALL", clients, period, rate, rows: shown, totals, grand };
}

export async function saveProfitCharge(actor: Principal, blId: string, amountRaw: string, invoiceRef: string, file?: File | null) {
  assertProfitAccess(actor);
  const amount = Number(String(amountRaw).replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount < 0) throw new OfficeError("Amount charged must be a number");
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { profitCharge: true } });
  if (!bl) throw new OfficeError("BL not found", 404);
  const before = bl.profitCharge ? { amountKsh: Number(bl.profitCharge.amountKsh), invoiceRef: bl.profitCharge.invoiceRef || "" } : null;
  let storedFileId = bl.profitCharge?.storedFileId || null;
  if (file && file.size > 0) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const stored = await saveUpload({ bytes, mimeType: file.type || "application/pdf", fileName: file.name || "invoice", uploadedById: actor.id });
    storedFileId = stored.id;
  }
  const saved = await prisma.profitCharge.upsert({
    where: { blId },
    create: { blId, amountKsh: amount, invoiceRef: invoiceRef.trim() || null, storedFileId, updatedById: actor.id },
    update: { amountKsh: amount, invoiceRef: invoiceRef.trim() || null, storedFileId, updatedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Profit",
    entityId: blId,
    module: "ADMIN",
    moneyRecord: true,
    summary: `Amount charged updated for ${bl.blNumber}`,
    before,
    after: { amountKsh: amount, invoiceRef: invoiceRef.trim() },
  });
  return saved;
}
