import { existsSync } from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARE_PENDING_UNPAID, SPARES_PDF_HEADER, SPARES_STORE_NAME } from "@/lib/spares";
import { SPARE_JOB_SIGNATURES, SPARE_SIGNED_ON_PAPER, spareCleanJobCardNumber, spareJobCardPdfFileName, spareJobPdfParts, spareJobPdfTotal } from "@/lib/spares-jobs";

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

export function sparePendingInvoicePdf(input: {
  kind: string;
  plate: string;
  ownerName?: string | null;
  customer: string;
  jobCardNo: string | null;
  invoiceNo?: string | null;
  dueDate?: string | null;
  totalKes: number;
  paidKes: number;
  lines: { code: string; name: string; qty: number; unitPriceKes: number }[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${SPARES_STORE_NAME} pending invoice`, Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  const balance = Math.max(0, input.totalKes - input.paidKes);
  drawHead(doc, SPARE_PENDING_UNPAID, `${input.invoiceNo ? `${input.invoiceNo} · ` : ""}${input.customer} · ${input.plate}${input.jobCardNo ? ` · Job ${input.jobCardNo}` : ""}`);
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#b42318").text(SPARE_PENDING_UNPAID, 40, 148);
  doc.font("Helvetica").fontSize(10).fillColor(INK).text(`Truck: ${input.plate}`, 40, 170);
  doc.text(`Owner: ${(input.ownerName || "").trim() || "—"}`, 40, 184);
  doc.text(`Job card: ${input.jobCardNo || "—"}`, 40, 198);
  doc.text(`Customer: ${input.customer}`, 40, 212);
  doc.text(`Due date: ${input.dueDate || "—"}`, 40, 226);
  let y = 252;
  for (const line of input.lines) {
    const amount = line.qty * line.unitPriceKes;
    doc.font("Helvetica").fontSize(10).fillColor(INK).text(`${line.name}  ${line.code}`, 40, y, { width: 320 });
    doc.text(`${line.qty} × ${line.unitPriceKes.toLocaleString("en-KE")}`, 360, y, { width: 90, align: "right" });
    doc.text(amount.toLocaleString("en-KE"), 460, y, { width: 90, align: "right" });
    y += 20;
  }
  y += 12;
  doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(`Total KES ${input.totalKes.toLocaleString("en-KE")}`, 40, y);
  doc.text(`Paid so far KES ${input.paidKes.toLocaleString("en-KE")}`, 40, y + 18);
  doc.fillColor("#b42318").text(`Balance KES ${balance.toLocaleString("en-KE")}`, 40, y + 36);
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(`${SPARES_STORE_NAME}. ${SPARE_PENDING_UNPAID}. This is not a paid receipt.`, 40, 760);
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

export function spareJobCardPdf(input: {
  blank?: boolean;
  detail: {
    number: string;
    plate: string;
    ownerName: string;
    trailerNo: string;
    driverName: string;
    driverPhone: string;
    mechanicName: string;
    mechanicPhone: string;
    supervisorName: string;
    supervisorPhone: string;
    odometerKm: number;
    complaint: string;
    findings: string;
    workDone: string;
    timeIn: Date;
    timeOut: Date | null;
    openedByName: string;
    openedAt: Date;
    approvedByName: string;
    approvedAt: Date | null;
    closedByName: string;
    closedAt: Date | null;
    inspectionReport?: string;
    lines: { name: string; code: string; qty: number; unitPriceKes: number; oldPartReturned: boolean; oldPartQty: number; noOldPart: boolean; noOldPartReason: string | null; status?: string; handedOverAt?: Date | string | null }[];
  };
  photos: { kind: string; bytes: Buffer | Uint8Array }[];
  signatures: { role: string; signerName: string; signedAt: Date; paper: boolean; imageBytes: Buffer | Uint8Array | null }[];
}): Promise<Buffer> {
  const card = { ...input.detail, number: spareCleanJobCardNumber(input.detail.number) };
  const fileName = spareJobCardPdfFileName({ plate: card.plate, openedAt: card.openedAt, number: card.number, blank: input.blank });
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: fileName.replace(/\.pdf$/i, ""), Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  drawHead(doc, input.blank ? "Job card" : `Job card ${card.number}`, `${card.number} · ${card.plate} · ${formatNairobiDateTime(card.timeIn)}`);
  let y = 156;
  const line = (text: string) => {
    doc.font("Helvetica").fontSize(10).fillColor(INK).text(text, 40, y, { width: 515 });
    y += 16;
  };
  line(`Truck: ${card.plate} · Owner: ${card.ownerName}`);
  line(`Trailer: ${card.trailerNo || "—"} · Driver: ${card.driverName} · ${card.driverPhone}`);
  line(`Odometer: ${card.odometerKm.toLocaleString("en-KE")} km`);
  line(`Complaint: ${card.complaint}`);
  line(`Opened by ${card.openedByName} · ${formatNairobiDateTime(card.openedAt)}`);
  if (card.approvedByName) line(`Approved by ${card.approvedByName}${card.approvedAt ? ` · ${formatNairobiDateTime(card.approvedAt)}` : ""}`);
  if (card.closedByName) line(`Closed by ${card.closedByName}${card.closedAt ? ` · ${formatNairobiDateTime(card.closedAt)}` : ""}`);
  if (card.timeOut) line(`Time out: ${formatNairobiDateTime(card.timeOut)}`);
  if (!input.blank) line(`Inspection report: ${card.inspectionReport || "—"}`);
  y += 6;
  doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text("Findings and work", 40, y);
  y += 16;
  if (input.blank) {
    for (let i = 0; i < 4; i += 1) {
      doc.moveTo(40, y + 14).lineTo(555, y + 14).strokeColor(LINE).stroke();
      y += 20;
    }
  } else {
    line(`Mechanic: ${card.mechanicName || "—"} · ${card.mechanicPhone || "—"}`);
    line(`Findings: ${card.findings || "—"}`);
    line(`Work done: ${card.workDone || "—"}`);
    line(`Supervisor: ${card.supervisorName || "—"} · ${card.supervisorPhone || "—"}`);
  }
  y += 6;
  doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text("Parts and old part returned", 40, y);
  y += 16;
  if (input.blank || !card.lines.length) {
    for (let i = 0; i < 5; i += 1) {
      doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("Part ________  Qty ____  Old part returned ____", 40, y);
      y += 16;
    }
  } else {
    const parts = spareJobPdfParts(card.lines);
    if (!parts.billed.length) line("No approved parts.");
    for (const row of parts.billed) {
      const old = row.oldPartReturned ? `old part ${row.oldPartQty}` : row.noOldPart ? `no old part: ${row.noOldPartReason || ""}` : "old part missing";
      const handed = row.handedOverAt ? " · handed over" : "";
      line(`${row.name} · ${row.code} · ${row.qty} · KES ${row.unitPriceKes.toLocaleString("en-KE")} · ${old}${handed}`);
    }
    if (parts.billed.length) line(`Total KES ${spareJobPdfTotal(card.lines).toLocaleString("en-KE")}`);
    if (parts.rejected.length) {
      y += 4;
      doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text("Rejected requests", 40, y);
      y += 14;
      for (const row of parts.rejected) {
        doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(`${row.name} · ${row.code} · ${row.qty} · rejected`, 40, y, { width: 515 });
        y += 14;
      }
    }
  }
  if (!input.blank) {
    const thumbs = input.photos.filter((photo) => photo.kind === "BEFORE" || photo.kind === "AFTER").slice(0, 4);
    if (thumbs.length) {
      y += 6;
      doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text("Photos", 40, y);
      y += 16;
      thumbs.forEach((photo, index) => {
        try {
          doc.image(Buffer.from(photo.bytes), 40 + index * 120, y, { fit: [110, 70] });
        } catch {
          /* Skip a photo the PDF engine cannot read. */
        }
      });
      y += 78;
    }
  }
  y += 8;
  doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text("Signatures", 40, y);
  y += 18;
  for (const row of SPARE_JOB_SIGNATURES) {
    if (y > 700) {
      doc.addPage();
      y = 48;
    }
    const sig = input.signatures.find((item) => item.role === row.role);
    doc.font("Helvetica").fontSize(9).fillColor(INK).text(row.label, 40, y);
    if (!input.blank && sig?.imageBytes) {
      try {
        doc.image(Buffer.from(sig.imageBytes), 180, y - 4, { fit: [120, 36] });
      } catch {
        /* Keep the name line if the signature image cannot be drawn. */
      }
    } else {
      doc.moveTo(180, y + 12).lineTo(340, y + 12).strokeColor(LINE).stroke();
    }
    const who = input.blank ? "Name ________  Date ________" : sig ? `${sig.paper ? SPARE_SIGNED_ON_PAPER : sig.signerName} · ${formatNairobiDateTime(sig.signedAt)}` : "Waiting";
    doc.text(who, 350, y, { width: 200 });
    y += 36;
  }
  doc.end();
  return done;
}

export function spareAntiTheftPdf(input: {
  perTruck: { plate: string; qty: number; km: number; perTenThousand: number | null }[];
  repeats: { number: string; plate: string; code: string }[];
  missingOld: { number: string; plate: string; code: string; name: string }[];
  mechanics: { name: string; count: number }[];
  open: { number: string; plate: string; overdue: boolean }[];
  samePerson: { number: string; plate: string; name: string }[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: "Anti-theft report", Author: SPARES_STORE_NAME } });
  const done = collect(doc);
  drawHead(doc, "Anti-theft report", formatNairobiDateTime(new Date()));
  let y = 156;
  const line = (text: string, bold = false) => {
    if (y > 760) {
      doc.addPage();
      y = 48;
    }
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).fillColor(INK).text(text, 40, y, { width: 515 });
    y += 16;
  };
  line("Parts per truck per 10,000 km", true);
  if (!input.perTruck.length) line("No job cards yet.");
  for (const row of input.perTruck) line(`${row.plate} · ${row.qty} parts · ${row.km.toLocaleString("en-KE")} km · ${row.perTenThousand == null ? "—" : `${row.perTenThousand} per 10,000 km`}`);
  y += 6;
  line("Repeat parts", true);
  if (!input.repeats.length) line("No repeat parts on job cards.");
  for (const row of input.repeats) line(`${row.plate} · ${row.code} · ${row.number}`);
  y += 6;
  line("Missing old-part returns", true);
  if (!input.missingOld.length) line("No missing old-part returns.");
  for (const row of input.missingOld) line(`${row.number} · ${row.plate} · ${row.name} · ${row.code}`);
  y += 6;
  line("Job cards per mechanic", true);
  if (!input.mechanics.length) line("No mechanic recorded yet.");
  for (const row of input.mechanics) line(`${row.name} · ${row.count}`);
  y += 6;
  line("Open and overdue job cards", true);
  if (!input.open.length) line("No open job cards.");
  for (const row of input.open) line(`${row.number} · ${row.plate}${row.overdue ? " · overdue" : ""}`);
  y += 6;
  line("Same person opened and closed", true);
  if (!input.samePerson.length) line("No job card was opened and closed by the same person.");
  for (const row of input.samePerson) line(`${row.number} · ${row.plate} · ${row.name}`);
  doc.end();
  return done;
}
