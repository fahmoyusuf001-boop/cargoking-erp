import { existsSync } from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import type { DoStatusPdfRow } from "@/lib/do-status-report";

const NAVY = "#12315c";
const INK = "#1b1f24";
const MUTED = "#5c6d80";
const HEAD = "#e7eef6";
const LINE = "#d5e1ee";
const OVERDUE_BG = "#fdecec";
const OVERDUE_INK = "#b42318";
const MISSING = "#dc2626";
const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";

const PAGE = { width: 841.89, height: 595.28, margin: 22 };
const HEADERS = ["Gate In", "Storage", "Consignee", "Destination", "Station", "BL", "D.O Current Status", "Entry Registered", "Cargo", "Shipping", "Days since discharge"];
const WEIGHTS = [0.7, 0.72, 1.02, 0.74, 0.9, 1.02, 1.12, 1.12, 1.0, 0.92, 0.84];

export type DoStatusPdfInput = {
  title: string;
  note: string;
  filters: string;
  generatedAt: string;
  generatedBy: string;
  files: number;
  containers: number;
  rows: DoStatusPdfRow[];
};

function logoPath(): string | null {
  const file = path.join(process.cwd(), "public", "brand", "logo.png");
  return existsSync(file) ? file : null;
}

function columnWidths(contentWidth: number): number[] {
  const sum = WEIGHTS.reduce((total, weight) => total + weight, 0);
  const widths = WEIGHTS.map((weight) => Math.floor((weight / sum) * contentWidth * 100) / 100);
  const used = widths.reduce((total, width) => total + width, 0);
  widths[widths.length - 1] = Math.round((widths[widths.length - 1] + (contentWidth - used)) * 100) / 100;
  return widths;
}

function cellValues(row: DoStatusPdfRow): string[] {
  return [row.gateIn, row.storage, row.consignee, row.destination, row.station, row.bl, row.status, row.entry, row.cargo, row.shipping, row.days];
}

/** Landscape D.O Status report for the GM. Same columns as the screen, with overdue storage marked. */
export function doStatusPdf(input: DoStatusPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: PAGE.margin, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const left = PAGE.margin;
  const contentWidth = PAGE.width - PAGE.margin * 2;
  const bottom = PAGE.height - 36;
  const widths = columnWidths(contentWidth);
  const logo = logoPath();
  let y = left;

  function drawBrand() {
    const top = left;
    if (logo) doc.image(logo, left, top, { fit: [46, 46] });
    const textLeft = logo ? left + 54 : left;
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text("CARGOKING EXPRESS LIMITED", textLeft, top + 4, { width: contentWidth - 54, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(14).fillColor(NAVY).text(input.title, textLeft, top + 18, { width: contentWidth - 54, lineBreak: false });
    doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(input.note, textLeft, top + 36, { width: contentWidth - 54, lineBreak: false });
    y = top + 54;
    doc.moveTo(left, y).lineTo(left + contentWidth, y).strokeColor(LINE).lineWidth(1).stroke();
    y += 8;
    doc.font("Helvetica").fontSize(8).fillColor(INK).text(`Generated ${input.generatedAt}  ·  Prepared by ${input.generatedBy || "—"}`, left, y, { width: contentWidth });
    y += 12;
    doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(input.filters, left, y, { width: contentWidth });
    y += 12;
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text(
      `${input.files} file${input.files === 1 ? "" : "s"}  ·  ${input.containers} container${input.containers === 1 ? "" : "s"}`,
      left,
      y,
      { width: contentWidth },
    );
    y += 16;
  }

  function drawColumns() {
    const height = 26;
    doc.save();
    doc.rect(left, y, contentWidth, height).fill(HEAD);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor(NAVY);
    let x = left;
    HEADERS.forEach((label, index) => {
      doc.text(label, x + 3, y + 5, { width: widths[index] - 6 });
      x += widths[index];
    });
    y += height;
  }

  function nextPage() {
    doc.addPage({ size: "A4", layout: "landscape", margin: PAGE.margin });
    y = left;
    drawColumns();
  }

  drawBrand();
  drawColumns();

  if (!input.rows.length) {
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("No files match this view and the active filters.", left, y + 8, { width: contentWidth });
  }

  for (const row of input.rows) {
    const cells = cellValues(row);
    doc.font("Helvetica").fontSize(7);
    const heights = cells.map((cell, index) => doc.heightOfString(cell || "—", { width: widths[index] - 6 }));
    const rowHeight = Math.max(16, ...heights) + 6;
    if (y + rowHeight > bottom) nextPage();
    if (row.storageOverdue) {
      doc.save();
      doc.rect(left, y, contentWidth, rowHeight).fill(OVERDUE_BG);
      doc.restore();
    }
    let x = left;
    cells.forEach((cell, index) => {
      const overdueStorage = index === 1 && row.storageOverdue;
      const missingStatus = index === 6 && row.statusMissing;
      doc.font(overdueStorage || missingStatus ? "Helvetica-Bold" : "Helvetica").fontSize(7);
      doc.fillColor(overdueStorage ? OVERDUE_INK : missingStatus ? MISSING : INK);
      doc.text(cell || "—", x + 3, y + 3, { width: widths[index] - 6 });
      x += widths[index];
    });
    doc.moveTo(left, y + rowHeight).lineTo(left + contentWidth, y + rowHeight).strokeColor(LINE).lineWidth(0.5).stroke();
    y += rowHeight;
  }

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    const page = doc.switchToPage(index);
    const bottomMargin = page.margins.bottom;
    page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor(MUTED);
    doc.text(TRIBUTE, left, PAGE.height - 24, { width: contentWidth - 90, lineBreak: false });
    doc.text(`Page ${index + 1} of ${range.count}`, left, PAGE.height - 24, { width: contentWidth, align: "right", lineBreak: false });
    page.margins.bottom = bottomMargin;
  }

  doc.end();
  return done;
}
