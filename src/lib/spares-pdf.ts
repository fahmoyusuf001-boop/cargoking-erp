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
  doc.moveTo(40, 104).lineTo(555, 104).strokeColor(LINE).stroke();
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
  let y = 156;
  let total = 0;
  for (const line of input.lines) {
    const amount = line.qty * line.unitPriceKes;
    total += amount;
    doc.font("Helvetica").fontSize(10).fillColor(INK).text(`${line.code}  ${line.name}`, 40, y, { width: 320 });
    doc.text(`${line.qty} × ${line.unitPriceKes.toLocaleString("en-KE")}`, 360, y, { width: 90, align: "right" });
    doc.text(amount.toLocaleString("en-KE"), 460, y, { width: 90, align: "right" });
    y += 20;
  }
  doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(`Total KES ${total.toLocaleString("en-KE")}`, 40, y + 12);
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(`${SPARES_STORE_NAME}. This receipt does not deduct transport or owner payments.`, 40, 760);
  doc.end();
  return done;
}
