import PDFDocument from "pdfkit";
import { containerSummaryParts, fieldPdfColumnWidths, fieldPdfFontSize, splitContainerWeightLabel } from "@/lib/field-loading";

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
const INK = "#1b1f24";
const WEIGHT = "#dc2626";

type PdfPiece = { text: string; color: string; bold?: boolean };

function containerPieces(text: string): PdfPiece[] | null {
  const parts = containerSummaryParts(text);
  const items = parts ? parts.items : [splitContainerWeightLabel(text)];
  if (!parts && !items[0]?.weight) return null;
  const pieces: PdfPiece[] = [];
  if (parts) pieces.push({ text: parts.prefix, color: INK });
  items.forEach((item, index) => {
    if (index) pieces.push({ text: ", ", color: INK });
    pieces.push({ text: item.number, color: INK });
    if (item.weight) pieces.push({ text: item.weight, color: WEIGHT, bold: true });
  });
  return pieces;
}

/** Lay container text out so a weight tag never splits after `W-`. */
export function layoutContainerPieces(pieces: PdfPiece[], width: number, measure: (text: string, bold?: boolean) => number): PdfPiece[][] {
  const lines: PdfPiece[][] = [[]];
  let used = 0;
  const widthOf = (piece: PdfPiece) => measure(piece.text, piece.bold);
  const place = (piece: PdfPiece) => {
    const size = widthOf(piece);
    if (used > 0 && used + size > width) {
      lines.push([]);
      used = 0;
    }
    lines[lines.length - 1].push(piece);
    used += size;
  };
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    const next = pieces[index + 1];
    if (next?.bold && !piece.bold && piece.text !== ", " && !piece.text.endsWith(" · ")) {
      const group = widthOf(piece) + widthOf(next);
      if (used > 0 && used + group > width && group <= width) {
        lines.push([]);
        used = 0;
      }
      place(piece);
      place(next);
      index += 1;
      continue;
    }
    place(piece);
  }
  return lines.filter((line) => line.length);
}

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
    doc.font("Helvetica-Bold").fontSize(Math.max(7, font - 0.5)).fillColor("#102040");
    const headerHeights = input.headers.map((label, index) => doc.heightOfString(label, { width: Math.max(12, widths[index] - 4) }));
    const height = Math.max(font + 8, ...headerHeights) + 6;
    if (y + height > bottom) nextPage();
    doc.save();
    doc.rect(left, y, contentWidth, height).fill(HEAD);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(Math.max(7, font - 0.5)).fillColor("#102040");
    let x = left;
    input.headers.forEach((label, index) => {
      doc.text(label, x + 2, y + 3, { width: Math.max(12, widths[index] - 4) });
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

  function measure(text: string, bold?: boolean) {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(font);
    return doc.widthOfString(text);
  }

  function cellHeight(docRef: PDFKit.PDFDocument, text: string, width: number, size: number, containers: boolean) {
    const pieces = containers ? containerPieces(text) : null;
    if (!pieces) return docRef.heightOfString(text, { width });
    const lines = layoutContainerPieces(pieces, width, measure);
    return Math.max(size + 2, lines.length * (size + 2));
  }

  function drawContainerCell(docRef: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, size: number) {
    const pieces = containerPieces(text);
    if (!pieces) {
      docRef.font("Helvetica").fontSize(size).fillColor(INK).text(text, x, y, { width });
      return;
    }
    const lines = layoutContainerPieces(pieces, width, measure);
    lines.forEach((line, lineIndex) => {
      let cursor = x;
      const top = y + lineIndex * (size + 2);
      line.forEach((piece) => {
        docRef.font(piece.bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(piece.color);
        docRef.text(piece.text, cursor, top, { lineBreak: false });
        cursor += docRef.widthOfString(piece.text);
      });
    });
  }

  function drawRows(rows: FieldPdfRow[]) {
    drawColumns();
    for (const row of rows) {
      doc.font("Helvetica").fontSize(font);
      const heights = row.cells.map((cell, index) => cellHeight(doc, cell || "—", widths[index] - 4, font, input.headers[index] === "Containers"));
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
      doc.font("Helvetica").fontSize(font).fillColor(INK);
      row.cells.forEach((cell, index) => {
        const value = cell || "—";
        if (input.headers[index] === "Containers") drawContainerCell(doc, value, x + 2, y + 2, widths[index] - 4, font);
        else doc.text(value, x + 2, y + 2, { width: widths[index] - 4 });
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
