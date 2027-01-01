import { existsSync } from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARES_PDF_HEADER, SPARES_STORE_NAME } from "@/lib/spares";

const NAVY = "#12315c";
const INK = "#1b1f24";
const MUTED = "#5c6d80";
const LINE = "#d5e1ee";

function logoPath(): string | null {
  const shopLogo = path.join(process.cwd(), "public", "ayg-auto-spares-logo.png");
  return existsSync(shopLogo) ? shopLogo : null;
}

function drawHead(doc: PDFKit.PDFDocument, title: string, subtitle: string) {
  const logo = logoPath();
  if (logo) doc.image(logo, 40, 32, { fit: [64, 64] });
  const left = logo ? 116 : 40;
  const headerLines = SPARES_PDF_HEADER.split("\n");
  doc.font("Helvetica-Bold").fontSize(13).fillColor(NAVY).text(headerLines[0] || SPARES_STORE_NAME, left, 34);
  doc.font("Helvetica").fontSize(9).fillColor(INK);
  headerLines.slice(1).forEach((line, index) => {
    doc.text(line, left, 50 + index * 11);
  });
  doc.moveTo(40, 104).lineTo(doc.page.width - 40, 104).strokeColor(LINE).stroke();
  doc.font("Helvetica-Bold").fontSize(13).fillColor(NAVY).text(title, 40, 114);
  doc.font("Helvetica").fontSize(9).fillColor(INK).text(subtitle, 40, 132);
}

function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  return done;
}

export function spareStatementPdf(input: {
  customer: string;
  balanceKes: number;
  rows: { at: Date; ref: string; detail: string; debit: number; credit: number; balance: number; overdue?: boolean }[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${SPARES_STORE_NAME} statement`, Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  drawHead(doc, "Customer statement", `${input.customer} · Balance KES ${input.balanceKes.toLocaleString("en-KE")} · ${formatNairobiDateTime(new Date())}`);
  let y = 156;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(NAVY);
  doc.text("Date", 40, y);
  doc.text("Detail", 120, y);
  doc.text("Debit", 360, y, { width: 55, align: "right" });
  doc.text("Credit", 420, y, { width: 55, align: "right" });
  doc.text("Balance", 480, y, { width: 70, align: "right" });
  y += 16;
  doc.font("Helvetica").fontSize(8).fillColor(INK);
  for (const row of input.rows) {
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    doc.fillColor(row.overdue ? "#b42318" : INK);
    doc.text(formatNairobiDateTime(row.at), 40, y, { width: 76 });
    doc.text(`${row.ref} · ${row.detail}`, 120, y, { width: 230 });
    doc.text(row.debit ? row.debit.toLocaleString("en-KE") : "—", 360, y, { width: 55, align: "right" });
    doc.text(row.credit ? row.credit.toLocaleString("en-KE") : "—", 420, y, { width: 55, align: "right" });
    doc.text(row.balance.toLocaleString("en-KE"), 480, y, { width: 70, align: "right" });
    y += 28;
  }
  if (!input.rows.length) doc.text("No approved issues or payments yet.", 40, y);
  doc.fontSize(8).fillColor(MUTED).text(`${SPARES_STORE_NAME} · Balances stay until Accounts records a payment.`, 40, 760);
  doc.end();
  return done;
}

export function spareIssueReceiptPdf(input: {
  kind: string;
  plate: string;
  ownerName?: string | null;
  outsideTruck?: boolean;
  customer: string;
  jobCardNo: string | null;
  payMode: string;
  decidedAt: Date;
  invoiceNo?: string | null;
  mpesaCode?: string | null;
  dueDate?: string | null;
  creditApprovedBy?: string | null;
  lines: { code: string; name: string; qty: number; unitPriceKes: number }[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${SPARES_STORE_NAME} invoice`, Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  const pay = `${input.payMode}${input.mpesaCode ? ` · ${input.mpesaCode}` : ""}${input.dueDate ? ` · Due ${input.dueDate}` : ""}${input.creditApprovedBy ? ` · Credit approved by ${input.creditApprovedBy}` : ""}`;
  drawHead(doc, input.kind === "SALE" ? "Sales invoice" : `${input.kind} receipt`, `${input.invoiceNo ? `${input.invoiceNo} · ` : ""}${input.customer} · ${input.plate}${input.jobCardNo ? ` · Job ${input.jobCardNo}` : ""} · ${pay} · ${formatNairobiDateTime(input.decidedAt)}`);
  doc.font("Helvetica").fontSize(10).fillColor(INK).text(`Truck: ${input.plate} · Owner: ${(input.ownerName || "").trim() || "—"}`, 40, 146);
  if (input.outsideTruck) doc.font("Helvetica-Bold").fontSize(10).fillColor("#b42318").text("Outside truck", 40, 160);
  let y = input.outsideTruck ? 180 : 166;
  let total = 0;
  for (const line of input.lines) {
    const amount = line.qty * line.unitPriceKes;
    total += amount;
    doc.font("Helvetica").fontSize(10).fillColor(INK).text(`${line.name}  ${line.code}`, 40, y, { width: 320 });
    doc.text(`${line.qty} × ${line.unitPriceKes.toLocaleString("en-KE")}`, 360, y, { width: 90, align: "right" });
    doc.text(amount.toLocaleString("en-KE"), 460, y, { width: 90, align: "right" });
    y += 20;
  }
  doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(`Total KES ${total.toLocaleString("en-KE")}`, 40, y + 12);
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(`${SPARES_STORE_NAME}. This receipt does not deduct transport or owner payments.`, 40, 760);
  doc.end();
  return done;
}

function money(value: number | undefined): string {
  return (value ?? 0).toLocaleString("en-KE");
}

export function spareSummaryPdf(input: {
  periodLabel: string;
  seeCost: boolean;
  seeProfit: boolean;
  seeStockValue: boolean;
  salesKes: number;
  costKes?: number;
  profitKes?: number;
  marginPct?: number;
  purchasesKes?: number;
  stockValueKes?: number;
  payments: { cashKes: number; mpesaKes: number; creditKes: number };
  months: { month: string; salesKes: number; costKes?: number; profitKes?: number; purchasesKes?: number; cashKes: number; mpesaKes: number; creditKes: number }[];
  aging: { notDue: number; d1to7: number; d8to30: number; d30plus: number };
  slowMoving: { code: string; name: string; qty: number; lastSold: string | null }[];
  topBySales: { code: string; name: string; qty: number; salesKes: number; profitKes?: number }[];
  topByQty?: { code: string; name: string; qty: number; salesKes: number }[];
  topByProfit: { code: string; name: string; profitKes: number }[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 40, info: { Title: `${SPARES_STORE_NAME} Summary`, Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  drawHead(doc, "Summary", input.periodLabel);
  let y = 156;
  const line = (text: string, bold = false) => {
    if (y > 520) {
      doc.addPage();
      y = 48;
    }
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor(INK).text(text, 40, y, { width: 760 });
    y += 16;
  };
  line(`Total sales KES ${money(input.salesKes)}`, true);
  if (input.seeCost) line(`Total cost (COGS) KES ${money(input.costKes)}`);
  if (input.seeProfit) line(`Total profit KES ${money(input.profitKes)} · Margin ${input.marginPct ?? 0}%`);
  if (input.seeCost) line(`Purchases / supplier spend KES ${money(input.purchasesKes)}`);
  if (input.seeStockValue) line(`Stock value at period end KES ${money(input.stockValueKes)}`);
  line(`Cash KES ${money(input.payments.cashKes)} · M-PESA KES ${money(input.payments.mpesaKes)} · Credit KES ${money(input.payments.creditKes)}`);
  y += 8;
  line("Top-selling parts · by quantity", true);
  for (const row of input.topByQty || []) line(`${row.code} · ${row.name} · qty ${row.qty} · KES ${money(row.salesKes)}`);
  y += 4;
  line("Top-selling parts · by sales value", true);
  for (const row of input.topBySales) line(`${row.code} · ${row.name} · KES ${money(row.salesKes)} · qty ${row.qty}${input.seeProfit ? ` · profit ${money(row.profitKes)}` : ""}`);
  y += 8;
  line("Month by month", true);
  for (const row of input.months) {
    const extra = [
      input.seeCost ? `cost ${money(row.costKes)}` : "",
      input.seeProfit ? `profit ${money(row.profitKes)}` : "",
      input.seeCost ? `purchases ${money(row.purchasesKes)}` : "",
    ].filter(Boolean).join(" · ");
    line(`${row.month} · sales ${money(row.salesKes)}${extra ? ` · ${extra}` : ""} · Cash ${money(row.cashKes)} · M-PESA ${money(row.mpesaKes)} · Credit ${money(row.creditKes)}`);
  }
  y += 8;
  line("Credit aging", true);
  line(`Not due ${money(input.aging.notDue)} · 1-7 days ${money(input.aging.d1to7)} · 8-30 days ${money(input.aging.d8to30)} · 30+ days ${money(input.aging.d30plus)}`);
  y += 8;
  line("Slow-moving stock (no sale 60+ days)", true);
  if (!input.slowMoving.length) line("None.");
  for (const row of input.slowMoving) line(`${row.code} · ${row.name} · ${row.qty} · last sale ${row.lastSold || "never"}`);
  if (input.seeProfit) {
    y += 8;
    line("Top 10 parts by profit", true);
    for (const row of input.topByProfit) line(`${row.code} · ${row.name} · KES ${money(row.profitKes)}`);
  }
  doc.fontSize(8).fillColor(MUTED).text(`${SPARES_STORE_NAME} · Sales use the invoice date. Purchases use the received date.`, 40, 540);
  doc.end();
  return done;
}

export function spareFrequentRepeatsPdf(input: { from: string; to: string; rows: { plate: string; code: string; name: string; count: number; shortestDays: number; lastDate: string; invoiceNo: string; jobCardNo: string }[] }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 40, info: { Title: `${SPARES_STORE_NAME} Frequent repeats`, Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  drawHead(doc, "Frequent repeats", `${input.from} to ${input.to}`);
  let y = 156;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY);
  doc.text("Truck", 40, y);
  doc.text("Part", 140, y);
  doc.text("Count", 420, y, { width: 50, align: "right" });
  doc.text("Shortest days", 480, y, { width: 80, align: "right" });
  doc.text("Last", 570, y);
  doc.text("Invoice / job", 640, y);
  y += 16;
  doc.font("Helvetica").fontSize(9).fillColor(INK);
  for (const row of input.rows) {
    if (y > 520) {
      doc.addPage();
      y = 48;
    }
    doc.text(row.plate, 40, y, { width: 90 });
    doc.text(`${row.code} · ${row.name}`, 140, y, { width: 270 });
    doc.text(String(row.count), 420, y, { width: 50, align: "right" });
    doc.text(String(row.shortestDays), 480, y, { width: 80, align: "right" });
    doc.text(row.lastDate, 570, y, { width: 64 });
    doc.text(`${row.invoiceNo} · ${row.jobCardNo}`, 640, y, { width: 150 });
    y += 16;
  }
  if (!input.rows.length) doc.text("No truck and part was repeated in this period.", 40, y);
  doc.end();
  return done;
}
