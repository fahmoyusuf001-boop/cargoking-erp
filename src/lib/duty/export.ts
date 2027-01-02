import { readFileSync } from "fs";
import path from "path";
import ExcelJS from "exceljs";
import { PDFDocument as PdfLibDocument, StandardFonts, rgb } from "pdf-lib";
import { calcDuty, type DutyInputLine, type DutyParams } from "./engine";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const TOP = 117.5;
const SIDE = 34;
const BOTTOM = 81;

export async function dutyEstimatePdf(title: string, params: DutyParams, lines: DutyInputLine[]) {
  const result = calcDuty(params, lines);
  const pdf = await PdfLibDocument.create();
  const source = await PdfLibDocument.load(readFileSync(path.join(process.cwd(), "public/brand/letterhead.pdf")));
  const background = await pdf.embedPage(source.getPages()[0]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.07, 0.16, 0.4);
  let page = pdf.addPage([PAGE_W, PAGE_H]);
  const paint = () => page.drawPage(background, { x: -9.583, y: -9.395 });
  paint();
  let y = PAGE_H - TOP - 16;
  page.drawText(title.slice(0, 70), { x: SIDE, y, size: 14, font: bold, color: navy });
  y -= 16;
  page.drawText(`Exchange ${params.fx}  ·  Freight USD ${params.freight}  ·  VAT ${(params.vat * 100).toFixed(0)}%  ·  IDF + RDL ${(params.idf * 100).toFixed(1)}%`, { x: SIDE, y, size: 9, font, color: navy });
  y -= 18;
  for (const [index, line] of result.lines.entries()) {
    if (y < BOTTOM) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      paint();
      y = PAGE_H - TOP - 16;
    }
    page.drawText(`${index + 1}. KES ${line.total.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, { x: SIDE, y, size: 10, font, color: navy });
    y -= 14;
  }
  page.drawText(`TOTAL  KES ${result.totals.total.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, { x: SIDE, y, size: 12, font: bold, color: navy });
  return Buffer.from(await pdf.save());
}

export async function dutyWorkbook(params: DutyParams, lines: DutyInputLine[]) {
  const result = calcDuty(params, lines);
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Duty");
  sheet.addRow(["Exchange", params.fx, "Freight USD", params.freight, "VAT", params.vat, "IDF + RDL", params.idf]);
  sheet.addRow(["Qty", "GW", "CBM", "FOB", "Freight", "CV USD", "CV KES", "Duty", "Excise", "VAT", "IDF", "Total"]);
  result.lines.forEach((line, index) => {
    const source = lines[index];
    sheet.addRow([source.qty || 0, source.gw || 0, source.cbm || 0, line.fob, line.freight, line.cvUsd, line.cvKes, line.duty, line.excise, line.vat, line.idf, line.total]);
  });
  sheet.addRow([]);
  sheet.addRow(["Total", result.totals.gw, result.totals.cbm, result.totals.fob, result.totals.freight, result.totals.cvUsd, result.totals.cvKes, result.totals.duty, result.totals.excise, result.totals.vat, result.totals.idf, result.totals.total]);
  return Buffer.from(await book.xlsx.writeBuffer());
}
