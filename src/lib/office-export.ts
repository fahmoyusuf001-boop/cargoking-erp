import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { accountingBreakdown, ACCOUNTING_EXPORT_COLUMNS, UPDATE_EXPORT_COLUMNS } from "./office";
import type { AccountingRow, UpdateRow } from "@/server/office-store";

function ksh(amount: number): string {
  return amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function cargoCell(row: UpdateRow): string {
  return row.cargoType === "LOOSE" ? `LOOSE CARGO · ${row.summary}` : `CONTAINERIZED · ${row.summary}`;
}

export function updatesMatrix(rows: UpdateRow[]): (string | number)[][] {
  const body = rows.map((row) => [
    row.dateReceived ?? "",
    row.consigneeName,
    row.clientLabel,
    row.blNumber,
    row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
    row.summary,
    row.eta ?? "",
    row.gateInDate ?? "",
    row.discharged ? "DISCHARGED" : "AWAITING DISCHARGE",
    row.priority ? "PRIORITY" : "",
  ]);
  return [[...UPDATE_EXPORT_COLUMNS], ...body];
}

export function accountingMatrix(rows: AccountingRow[]): (string | number)[][] {
  const body = rows.map((row) => {
    const money = accountingBreakdown(row.draft);
    const other = money.lines.filter((line) => line.key.startsWith("other-")).reduce((sum, line) => sum + line.ksh, 0);
    return [
      row.dateReceived ?? "",
      row.consigneeName,
      row.clientLabel,
      row.blNumber,
      row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
      row.summary,
      row.eta ?? "",
      row.gateInDate ?? "",
      "DISCHARGED",
      row.draft.portCfs,
      row.draft.shippingAmount,
      row.draft.shippingCurrency,
      money.shippingKsh,
      row.draft.kraFacilitation,
      row.draft.operations,
      row.draft.transportation,
      row.draft.destination,
      row.draft.destination.toUpperCase() === "NAIROBI" ? 0 : row.draft.extraTransport,
      other,
      money.totalKsh,
    ];
  });
  return [[...ACCOUNTING_EXPORT_COLUMNS], ...body];
}

export async function matrixXlsx(title: string, matrix: (string | number)[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(title.slice(0, 31));
  sheet.addRow(["CARGOKING EXPRESS LIMITED"]);
  sheet.addRow([title]);
  sheet.addRow([]);
  for (const row of matrix) sheet.addRow(row);
  sheet.getRow(4).font = { bold: true };
  const out = await book.xlsx.writeBuffer();
  return Buffer.from(out);
}

export function matrixPdf(title: string, matrix: (string | number)[][], subtitle = ""): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(16).text("CARGOKING EXPRESS LIMITED", { align: "center" });
  doc.moveDown(0.2);
  doc.fontSize(12).text(title, { align: "center" });
  if (subtitle) doc.fontSize(10).text(subtitle, { align: "center" });
  doc.moveDown(0.6);
  const [header, ...body] = matrix;
  doc.fontSize(8);
  const width = 760 / Math.max(header.length, 1);
  const draw = (cells: (string | number)[], bold = false) => {
    if (bold) doc.font("Helvetica-Bold");
    else doc.font("Helvetica");
    const y = doc.y;
    cells.forEach((cell, index) => {
      doc.text(String(cell), 36 + index * width, y, { width: width - 4, height: 24 });
    });
    doc.moveDown(0.8);
  };
  draw(header, true);
  for (const row of body) {
    if (doc.y > 520) doc.addPage();
    draw(row);
  }
  doc.end();
  return done;
}

export const STATEMENT_EXPORT_COLUMNS = [
  "Date",
  "Entry number",
  "Client",
  "Consignee",
  "BL number",
  "Gate In",
  "PORT/CFS CHARGES (KSH)",
  "SHIPPING CHARGES",
  "Shipping currency",
  "Shipping in KSH",
  "Extra charges (KSH)",
  "KRA FACILITATIONS (KSH)",
  "OPERATIONS (KSH)",
  "TRANSPORTATION (KSH)",
  "Destination",
  "EXTRA TRANSPORT (KSH)",
  "Other charges (KSH)",
  "TOTAL (KSH)",
] as const;

export function statementMatrix(rows: {
  gateInDate: string | null;
  entryNumber: string;
  clientLabel: string;
  consigneeName: string;
  blNumber: string;
  draft: AccountingRow["draft"];
  extras: { ksh: number }[];
}[]): (string | number)[][] {
  const body = rows.map((row) => {
    const money = accountingBreakdown(row.draft);
    const other = money.lines.filter((line) => line.key.startsWith("other-")).reduce((sum, line) => sum + line.ksh, 0);
    const extras = row.extras.reduce((sum, line) => sum + line.ksh, 0);
    return [
      row.gateInDate ?? "",
      row.entryNumber,
      row.clientLabel,
      row.consigneeName,
      row.blNumber,
      row.gateInDate ?? "",
      row.draft.portCfs,
      row.draft.shippingAmount,
      row.draft.shippingCurrency,
      money.shippingKsh,
      extras,
      row.draft.kraFacilitation,
      row.draft.operations,
      row.draft.transportation,
      row.draft.destination,
      row.draft.destination.toUpperCase() === "NAIROBI" ? 0 : row.draft.extraTransport,
      other,
      Math.round((money.totalKsh + extras) * 100) / 100,
    ];
  });
  return [[...STATEMENT_EXPORT_COLUMNS], ...body];
}

export function statementTitle(consignee: string, from: string | null, to: string | null) {
  const range = from || to ? `${from || "…"} to ${to || "…"}` : "All ETA dates";
  return `Statement — ${consignee} — ${range}`;
}

export function cleanStatementPdf(consignee: string, from: string | null, to: string | null, rows: AccountingRow[]): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 48, size: "A4" });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.font("Helvetica-Bold").fontSize(18).text("CARGOKING EXPRESS LIMITED", { align: "center" });
  doc.moveDown(0.3);
  doc.font("Helvetica").fontSize(12).text(statementTitle(consignee, from, to), { align: "center" });
  doc.fontSize(9).fillColor("#555").text("Amounts in KSH. A USD shipping charge is shown in both currencies.", { align: "center" });
  doc.fillColor("#111").moveDown(1);
  let grand = 0;
  for (const row of rows) {
    const money = accountingBreakdown(row.draft);
    grand += money.totalKsh;
    doc.font("Helvetica-Bold").fontSize(12).text(row.blNumber);
    doc.font("Helvetica").fontSize(10).text(`${row.consigneeName} · ${row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · ${row.summary}`);
    doc.text(`ETA ${row.eta ?? "—"} · Gate in ${row.gateInDate ?? "—"} · ${row.draft.destination}`);
    doc.moveDown(0.4);
    for (const line of money.lines) {
      const y = doc.y;
      const original = line.currency === "USD" ? `USD ${ksh(line.original)}` : "";
      doc.text(line.label, 48, y, { width: 320 });
      doc.text(original, 360, y, { width: 90, align: "right" });
      doc.text(ksh(line.ksh), 450, y, { width: 90, align: "right" });
      doc.moveDown(0.35);
    }
    const totalY = doc.y + 4;
    doc.moveTo(48, totalY).lineTo(547, totalY).stroke();
    doc.font("Helvetica-Bold").text("TOTAL", 48, totalY + 6, { width: 320 });
    doc.text(`KSH ${ksh(money.totalKsh)}`, 400, totalY + 6, { width: 140, align: "right" });
    doc.moveDown(1.4);
  }
  if (rows.length > 1) {
    doc.font("Helvetica-Bold").fontSize(12).text(`STATEMENT TOTAL  KSH ${ksh(grand)}`, { align: "right" });
  }
  if (rows.length === 0) doc.font("Helvetica").text("No discharged files in this range.");
  doc.end();
  return done;
}
