import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type { StatementModel } from "./statement";

export async function workbookToBuffer(book: ExcelJS.Workbook): Promise<Buffer> {
  const out = await book.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function statementWorkbook(model: StatementModel): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Statement");
  sheet.addRow([model.clientName]);
  sheet.addRow([model.title]);
  sheet.addRow([]);
  const header = sheet.addRow(model.columns);
  header.font = { bold: true };
  for (const line of model.lines) {
    sheet.addRow([line.consignee, line.entryNumber, line.blNumber, line.description, line.containerQty, line.amount ?? ""]);
    if (line.description && model.lines) {
      const note = line.subrows.find((sub) => sub.amount == null && /TON|PCS|PKG/i.test(sub.label));
      if (note) sheet.addRow(["", "", "", note.label, "", ""]);
    }
    for (const sub of line.subrows) {
      if (sub.amount == null && /TON|PCS|PKG/i.test(sub.label)) continue;
      sheet.addRow(["", "", "", "", sub.label, sub.amount ?? ""]);
    }
  }
  const total = sheet.addRow(["", "", "", "", "TOTAL WILL BE", model.total]);
  total.font = { bold: true };
  if (model.payments.length) {
    sheet.addRow([]);
    for (const payment of model.payments) sheet.addRow(["", "", "", "", payment.label, payment.amount]);
    if (model.balance != null) sheet.addRow(["", "", "", "", "BALANCE", model.balance]);
  }
  sheet.getColumn(6).numFmt = "#,##0.00";
  return workbookToBuffer(book);
}

export async function monthWorkbook(rows: Record<string, string | number | null>[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("ETA month");
  if (rows.length === 0) sheet.addRow(["No BLs"]);
  else {
    sheet.addRow(Object.keys(rows[0]));
    for (const row of rows) sheet.addRow(Object.values(row));
  }
  return workbookToBuffer(book);
}

const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";

export function statementPdf(model: StatementModel): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape", bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.font("Helvetica-Bold").fontSize(12).text("CARGOKING EXPRESS LIMITED", { align: "center" });
  doc.moveDown(0.15);
  doc.font("Helvetica-Bold").fontSize(11).text(model.title, { align: "center" });
  doc.font("Helvetica").fontSize(9).text(`Client: ${model.clientName}`, { align: "center" });
  doc.text(`Period: ${model.title}`, { align: "center" });
  doc.moveDown(0.5);
  const columns = [130, 110, 100, 160, 80, 80];
  const headers = model.columns;
  let x = doc.x;
  const startX = x;
  doc.fontSize(8);
  headers.forEach((header, index) => {
    doc.text(header, x, doc.y, { width: columns[index], continued: false });
    x += columns[index];
  });
  doc.moveDown(0.4);
  const draw = (cells: string[]) => {
    const y = doc.y;
    let cursor = startX;
    cells.forEach((cell, index) => {
      doc.text(cell, cursor, y, { width: columns[index] - 6 });
      cursor += columns[index];
    });
    doc.moveDown(0.3);
  };
  for (const line of model.lines) {
    draw([line.consignee, line.entryNumber, line.blNumber, line.description, line.containerQty, line.amount == null ? "" : String(line.amount)]);
    for (const sub of line.subrows) draw(["", "", "", "", sub.label, sub.amount == null ? "" : String(sub.amount)]);
  }
  doc.fontSize(10).text(`TOTAL WILL BE    ${model.total}`);
  if (model.balance != null) doc.text(`Balance    ${model.balance}`);
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const width = doc.page.width;
    const height = doc.page.height;
    doc.font("Helvetica").fontSize(8).fillColor("#445566");
    doc.text(`Page ${index + 1} of ${range.count}`, 36, height - 36, { width: width - 72, align: "right", lineBreak: false });
    doc.text(TRIBUTE, 36, height - 22, { width: width - 72, align: "center", lineBreak: false });
  }
  doc.end();
  return done;
}

export async function templateWorkbook(kind: "bl" | "statement"): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(kind === "bl" ? "BLs" : "Statement");
  if (kind === "bl") {
    sheet.addRow(["BL Number", "Client", "Consignee", "Cargo Type", "Container Number", "Size", "Container Type", "ETA", "Description", "Entry Number"]);
    sheet.addRow(["DEMO-BL-NEW", "DEMO Client", "DEMO Consignee", "Containerised", "DMOU9990001", "40", "HC", "2026-12-01", "DEMO GOODS", "26DEMO0000099"]);
  } else {
    sheet.addRow(["", "", "STATEMENT FROM 01/12/2026"]);
    sheet.addRow(["CONSIGNEE NAME", "ENTRY NUMBER", "BL NUMBER", "DESCRIPTION", "CNTR SIZE", "AMOUNT"]);
    sheet.addRow(["DEMO Consignee", "26DEMO0000099", "DEMO-BL-NEW", "DEMO GOODS", "1X40", 350000]);
    sheet.addRow(["", "", "", "", "TOTAL WILL BE", 350000]);
  }
  return workbookToBuffer(book);
}
