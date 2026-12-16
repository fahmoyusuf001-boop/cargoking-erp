import PDFDocument from "pdfkit";
import { fieldPdfColumnWidths, fieldPdfFontSize } from "@/lib/field-loading";

/** A4 landscape, points. */
export const FIELD_PDF_PAGE = { width: 841.89, height: 595.28, margin: 22 };

export type FieldPdfRow = { cells: string[]; late?: boolean };
export type FieldPdfSection = { title: string; tone: "amber" | "red"; rows: FieldPdfRow[] };

const AMBER = "#f4d48a";
const AMBER_INK = "#5c3b00";
const RED = "#e7a39c";
const RED_INK = "#6e1212";
const LATE = "#fde8e4";
const HEAD = "#e7eef6";

export function fieldLoadingPdf(input: {
  title: string;
  printedAt: string;
  headers: string[];
  weights: number[];
  rows?: FieldPdfRow[];
  sections?: FieldPdfSection[];
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: FIELD_PDF_PAGE.margin, bufferPages: false });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const contentWidth = FIELD_PDF_PAGE.width - FIELD_PDF_PAGE.margin * 2;
  const rowCount = input.sections ? input.sections.reduce((sum, section) => sum + section.rows.length, 0) : (input.rows || []).length;
  const font = fieldPdfFontSize(rowCount, input.headers.length);
  const widths = fieldPdfColumnWidths(input.weights, contentWidth);
  const bottom = FIELD_PDF_PAGE.height - 18;
  const left = FIELD_PDF_PAGE.margin;

  doc.font("Helvetica-Bold").fontSize(11).fillColor("#102040");
  doc.text(`${input.title}    ${input.printedAt}    ${rowCount} ${rowCount === 1 ? "row" : "rows"}`, left, left, { width: contentWidth, lineBreak: false });
  let y = left + 16;

  function nextPage() {
    doc.addPage({ size: "A4", layout: "landscape", margin: FIELD_PDF_PAGE.margin });
    y = left;
  }

  function drawColumns() {
    const height = font + 8;
    if (y + height > bottom) nextPage();
    doc.save();
    doc.rect(left, y, contentWidth, height).fill(HEAD);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(Math.max(7, font - 0.5)).fillColor("#102040");
    let x = left;
    input.headers.forEach((label, index) => {
      doc.text(label, x + 2, y + 3, { width: widths[index] - 4, lineBreak: false });
      x += widths[index];
    });
    y += height;
  }

  function drawBand(title: string, tone: "amber" | "red") {
    const height = font + 8;
    if (y + height + font + 12 > bottom) nextPage();
    doc.save();
    doc.rect(left, y, contentWidth, height).fill(tone === "amber" ? AMBER : RED);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(font).fillColor(tone === "amber" ? AMBER_INK : RED_INK);
    doc.text(title, left + 6, y + 2, { width: contentWidth - 12, lineBreak: false });
    y += height + 2;
  }

  function drawRows(rows: FieldPdfRow[]) {
    drawColumns();
    for (const row of rows) {
      doc.font("Helvetica").fontSize(font);
      const heights = row.cells.map((cell, index) => doc.heightOfString(cell || "—", { width: widths[index] - 4 }));
      const rowHeight = Math.max(font + 5, ...heights) + 3;
      if (y + rowHeight > bottom) {
        nextPage();
        drawColumns();
      }
      if (row.late) {
        doc.save();
        doc.rect(left, y, contentWidth, rowHeight).fill(LATE);
        doc.restore();
      }
      let x = left;
      doc.font("Helvetica").fontSize(font).fillColor("#1b1f24");
      row.cells.forEach((cell, index) => {
        doc.text(cell || "—", x + 2, y + 2, { width: widths[index] - 4 });
        x += widths[index];
      });
      y += rowHeight;
    }
  }

  if (input.sections) {
    for (const section of input.sections) {
      drawBand(`${section.title} (${section.rows.length})`, section.tone);
      drawRows(section.rows);
      y += 8;
    }
  } else {
    drawRows(input.rows || []);
  }
  doc.end();
  return done;
}
