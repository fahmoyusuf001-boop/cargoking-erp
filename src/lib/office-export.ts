import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { PDFDocument as PdfLibDocument, StandardFonts, rgb } from "pdf-lib";
import { accountingBreakdown, blWithContainers, destinationLabel, phaseLabel, statementLedger, ACCOUNTING_EXPORT_COLUMNS, UPDATE_EXPORT_COLUMNS, type ChargeSource } from "./office";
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
    blWithContainers(row.blNumber, row.containers),
    row.goodsDescription || "Not set",
    row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
    row.summary,
    row.eta ?? "",
    row.vessel,
    row.voyage,
    row.shippingLine,
    row.dischargeDate ?? "",
    row.gateInDate ?? "",
    phaseLabel(row.phase),
    row.priority ? "PRIORITY" : "",
    row.clearanceLabel,
    row.finalDestinationTown || "",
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
      blWithContainers(row.blNumber, row.containers),
      row.goodsDescription || "Not set",
      row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED",
      row.summary,
      row.eta ?? "",
      row.vessel,
      row.voyage,
      row.shippingLine,
      row.dischargeDate ?? "",
      row.gateInDate ?? "",
      phaseLabel(row.phase),
      row.finalDestinationTown || "",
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
  const sheetName = title.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Export";
  const sheet = book.addWorksheet(sheetName);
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
  "Description of Goods",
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
  containers?: { size?: string | null; containerType?: string | null }[];
  goodsDescription?: string;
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
      row.consigneeName || "—",
      blWithContainers(row.blNumber, row.containers),
      row.goodsDescription || "Not set",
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
    doc.font("Helvetica-Bold").fontSize(12).text(blWithContainers(row.blNumber, row.containers));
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

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const SIDE = 40;
const HEADER = 92;
const FOOTER = 42;
const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";

type StatementHeading = { title: string; client: string; period: string };

function drawStatementFrame(
  page: ReturnType<PdfLibDocument["addPage"]>,
  font: Awaited<ReturnType<PdfLibDocument["embedFont"]>>,
  bold: Awaited<ReturnType<PdfLibDocument["embedFont"]>>,
  heading: StatementHeading,
  pageNo: number,
  pageCount: number,
) {
  const navy = rgb(0.07, 0.16, 0.4);
  const ink = rgb(0.09, 0.13, 0.18);
  const muted = rgb(0.33, 0.4, 0.48);
  page.drawText("CARGOKING EXPRESS LIMITED", { x: SIDE, y: PAGE_H - 28, size: 12, font: bold, color: navy });
  page.drawText(heading.title.slice(0, 90), { x: SIDE, y: PAGE_H - 46, size: 11, font: bold, color: navy });
  page.drawText(`Client: ${heading.client || "—"}`.slice(0, 110), { x: SIDE, y: PAGE_H - 62, size: 9, font, color: ink });
  page.drawText(`Period: ${heading.period || "—"}`.slice(0, 110), { x: SIDE, y: PAGE_H - 76, size: 9, font, color: ink });
  const pages = `Page ${pageNo} of ${pageCount}`;
  page.drawText(pages, { x: PAGE_W - SIDE - font.widthOfTextAtSize(pages, 8), y: 26, size: 8, font, color: muted });
  const tributeWidth = font.widthOfTextAtSize(TRIBUTE, 8);
  page.drawText(TRIBUTE, { x: Math.max(SIDE, (PAGE_W - tributeWidth) / 2), y: 12, size: 8, font, color: muted });
}

type LetterheadRow = {
  gateInDate: string | null;
  entryNumber: string;
  clientLabel: string;
  consigneeName: string;
  destination?: string | null;
  blNumber: string;
  containers?: { size?: string | null; containerType?: string | null }[];
  goodsDescription?: string;
  vessel?: string;
  voyage?: string;
  shippingLine?: string;
  dischargeDate?: string | null;
  draft: AccountingRow["draft"];
  extras: { label?: string; ksh: number; invoiceRef?: string; sideBySide?: string }[];
};

/** Portrait A4 statement. Plain text header, no letterhead. The tribute footer stays. */
export async function letterheadStatementPdf(title: string, rows: LetterheadRow[], details?: { client?: string; period?: string }): Promise<Buffer> {
  const pdf = await PdfLibDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.07, 0.16, 0.4);
  const ink = rgb(0.09, 0.13, 0.18);
  const muted = rgb(0.33, 0.4, 0.48);
  const heading: StatementHeading = { title, client: details?.client || "—", period: details?.period || "—" };
  const made: ReturnType<PdfLibDocument["addPage"]>[] = [];

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  made.push(page);
  let y = PAGE_H - HEADER;

  const nextPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    made.push(page);
    y = PAGE_H - HEADER;
  };
  const room = (need: number) => {
    if (y - need < FOOTER) nextPage();
  };

  room(20);
  page.drawText("Amounts in KSH. A USD charge is shown in both currencies.", { x: SIDE, y, size: 9, font, color: muted });
  y -= 18;

  let grand = 0;
  for (const row of rows) {
    const money = accountingBreakdown(row.draft);
    const extraLines = row.extras.filter((line) => line.ksh !== 0).map((line) => ({
      label: line.label || "Extra charge",
      note: [line.invoiceRef, line.sideBySide].filter(Boolean).join(" · "),
      ksh: line.ksh,
    }));
    const lines = [
      ...money.lines.map((line) => ({
        label: line.label,
        note: line.currency === "USD" ? `USD ${ksh(line.original)}` : "",
        ksh: line.ksh,
      })),
      ...extraLines,
    ];
    room(62 + lines.length * 13);
    page.drawText(blWithContainers(row.blNumber, row.containers).slice(0, 90), { x: SIDE, y, size: 11, font: bold, color: navy });
    y -= 13;
    const meta = `Consignee: ${row.consigneeName || "—"} · ${row.clientLabel} · ${row.goodsDescription || "Not set"} · ${row.vessel || "Vessel not set"} ${row.voyage || ""} · ${row.shippingLine || "Line not set"} · Discharge ${row.dischargeDate || "—"} · Gate in ${row.gateInDate || "—"} · Entry ${row.entryNumber || "—"}`;
    page.drawText(meta.slice(0, 110), { x: SIDE, y, size: 8.5, font, color: muted });
    y -= 12;
    page.drawText(`Destination: ${destinationLabel(row.destination)}`, { x: SIDE, y, size: 8.5, font, color: muted });
    y -= 15;
    for (const line of lines) {
      page.drawText(line.label.slice(0, 40), { x: SIDE, y, size: 9, font, color: ink });
      if (line.note) page.drawText(line.note, { x: SIDE + 240, y, size: 9, font, color: muted });
      const amount = ksh(line.ksh);
      page.drawText(amount, { x: PAGE_W - SIDE - font.widthOfTextAtSize(amount, 9), y, size: 9, font, color: ink });
      y -= 13;
    }
    const total = Math.round((money.totalKsh + extraLines.reduce((sum, line) => sum + line.ksh, 0)) * 100) / 100;
    grand += total;
    const totalLabel = `TOTAL  KSH ${ksh(total)}`;
    page.drawText(totalLabel, { x: PAGE_W - SIDE - bold.widthOfTextAtSize(totalLabel, 10), y, size: 10, font: bold, color: navy });
    y -= 18;
  }

  if (rows.length === 0) {
    room(16);
    page.drawText("No statements in this selection.", { x: SIDE, y, size: 11, font, color: muted });
  } else if (rows.length > 1) {
    room(20);
    const label = `STATEMENT TOTAL  KSH ${ksh(Math.round(grand * 100) / 100)}`;
    page.drawText(label, { x: PAGE_W - SIDE - bold.widthOfTextAtSize(label, 12), y, size: 12, font: bold, color: navy });
  }

  made.forEach((sheet, index) => drawStatementFrame(sheet, font, bold, heading, index + 1, made.length));
  return Buffer.from(await pdf.save());
}

const KES = '"KES" #,##0.00';

/** Plain workbook. No letterhead and no logo. */
export async function plainStatementXlsx(input: {
  client: string;
  from: string;
  to: string;
  generated: string;
  lines: ChargeSource[];
}): Promise<Buffer> {
  const ledger = statementLedger(input.lines);
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Statement");
  sheet.addRow(["Client", input.client]);
  sheet.addRow(["Statement period", input.from && input.to ? `${input.from} to ${input.to}` : ""]);
  sheet.addRow(["Generated", input.generated]);
  sheet.addRow([]);
  const header = sheet.addRow(["Date", "Reference", "Description", "Debit", "Credit", "Running balance"]);
  header.font = { bold: true };
  for (const line of ledger.rows) {
    const row = sheet.addRow([line.date, line.reference, line.description, line.debit, line.credit, line.balance]);
    row.getCell(4).numFmt = KES;
    row.getCell(5).numFmt = KES;
    row.getCell(6).numFmt = KES;
  }
  const totals = sheet.addRow(["", "", "Closing balance", ledger.totalDebit, ledger.totalCredit, ledger.balance]);
  totals.font = { bold: true };
  totals.getCell(4).numFmt = KES;
  totals.getCell(5).numFmt = KES;
  totals.getCell(6).numFmt = KES;
  sheet.views = [{ state: "frozen", ySplit: header.number, xSplit: 0 }];
  sheet.getColumn(1).width = 14;
  sheet.getColumn(2).width = 20;
  sheet.getColumn(3).width = 46;
  sheet.getColumn(4).width = 18;
  sheet.getColumn(5).width = 18;
  sheet.getColumn(6).width = 22;
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** One BL's statement of charges. Plain header, no letterhead. */
export async function letterheadChargesPdf(input: {
  blNumber: string;
  client: string;
  consignee?: string | null;
  destination?: string | null;
  containers: string;
  containerBadge?: string | null;
  goodsDescription?: string | null;
  date: string;
  lines: ChargeSource[];
}): Promise<Buffer> {
  const pdf = await PdfLibDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.07, 0.16, 0.4);
  const ink = rgb(0.09, 0.13, 0.18);
  const ledger = statementLedger(input.lines);
  const heading: StatementHeading = {
    title: `Statement — ${input.blNumber}${input.containerBadge ? ` ${input.containerBadge}` : ""}`,
    client: input.client,
    period: input.date || "—",
  };
  const made: ReturnType<PdfLibDocument["addPage"]>[] = [];
  let page = pdf.addPage([PAGE_W, PAGE_H]);
  made.push(page);
  let y = PAGE_H - HEADER;
  const nextPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    made.push(page);
    y = PAGE_H - HEADER;
  };
  const room = (need: number) => {
    if (y - need < FOOTER) nextPage();
  };
  room(70);
  page.drawText(`BL: ${input.blNumber}${input.containerBadge ? ` ${input.containerBadge}` : ""}`.slice(0, 90), { x: SIDE, y, size: 10, font, color: ink });
  y -= 13;
  page.drawText(`Consignee: ${(input.consignee || "—").slice(0, 80)}`, { x: SIDE, y, size: 10, font, color: ink });
  y -= 13;
  page.drawText(`Destination: ${destinationLabel(input.destination)}`, { x: SIDE, y, size: 10, font, color: ink });
  y -= 13;
  page.drawText(`Description of Goods: ${(input.goodsDescription || "Not set").slice(0, 90)}`, { x: SIDE, y, size: 10, font, color: ink });
  y -= 13;
  page.drawText(`Containers: ${input.containers || "—"}`.slice(0, 100), { x: SIDE, y, size: 10, font, color: ink });
  y -= 18;
  for (const line of ledger.rows) {
    room(16);
    const money = line.credit > 0 ? `Credit ${ksh(line.credit)}` : ksh(line.debit);
    page.drawText(line.description.slice(0, 52), { x: SIDE, y, size: 9, font, color: ink });
    page.drawText(money, { x: PAGE_W - SIDE - font.widthOfTextAtSize(money, 9), y, size: 9, font, color: ink });
    y -= 13;
  }
  room(20);
  const closing = `BALANCE  KSH ${ksh(ledger.balance)}`;
  page.drawText(closing, { x: PAGE_W - SIDE - bold.widthOfTextAtSize(closing, 11), y, size: 11, font: bold, color: navy });
  made.forEach((sheet, index) => drawStatementFrame(sheet, font, bold, heading, index + 1, made.length));
  return Buffer.from(await pdf.save());
}
