import { existsSync } from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import type { OwnFleetMatchRow } from "@/lib/own-fleet-loads";

export { ownFleetPdfFileName } from "@/lib/own-fleet-loads";

const NAVY = "#12315c";
const INK = "#1b1f24";
const MUTED = "#5c6d80";
const HEAD = "#e7eef6";
const LINE = "#d5e1ee";
const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";
const PAGE = { width: 841.89, height: 595.28, margin: 22 };
const HEADERS = ["Container", "BL", "Consignee", "Entry", "Weight (kg)", "Destination", "Stage", "Station", "Days since D.O.", "Reservation"];
const WEIGHTS = [1.05, 1.15, 1.15, 1.35, 0.75, 0.9, 1.2, 0.8, 0.7, 1.05];

export function ownFleetReservationStatus(row: Pick<OwnFleetMatchRow, "reservedByName">): string {
  return row.reservedByName ? `Reserved by ${row.reservedByName}` : "Not reserved";
}

export function ownFleetPdfCells(row: OwnFleetMatchRow): string[] {
  return [
    row.containerNumber,
    row.blNumber,
    row.partyLabel,
    row.entryLabel,
    row.weightKg == null ? "—" : Math.round(row.weightKg).toLocaleString("en-KE"),
    row.destination,
    row.stageLabel,
    row.stationBadge,
    row.daysSinceDo == null ? "—" : String(row.daysSinceDo),
    ownFleetReservationStatus(row),
  ];
}

export function selectOwnFleetPdfRows(rows: OwnFleetMatchRow[], selectedIds: string[]): OwnFleetMatchRow[] {
  const wanted = new Set(selectedIds);
  return rows.filter((row) => wanted.has(row.containerId));
}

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

/** Landscape light-load list with the company letterhead. Printing does not change status. */
export function ownFleetLoadsPdf(input: {
  rows: OwnFleetMatchRow[];
  printedAt: string;
  stationLabel?: string;
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: PAGE.margin, bufferPages: true, info: { Title: "CK LIGHT LOADS", Author: "CARGOKING EXPRESS LIMITED" } });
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
    doc.font("Helvetica-Bold").fontSize(14).fillColor(NAVY).text("Light loads for CK trucks", textLeft, top + 18, { width: contentWidth - 54, lineBreak: false });
    const station = (input.stationLabel || "").trim();
    doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(
      `${input.rows.length} container${input.rows.length === 1 ? "" : "s"}${station && station !== "All" ? ` · ${station}` : ""} · Printed ${input.printedAt}`,
      textLeft,
      top + 36,
      { width: contentWidth - 54, lineBreak: false },
    );
    y = top + 54;
    doc.moveTo(left, y).lineTo(left + contentWidth, y).strokeColor(LINE).lineWidth(1).stroke();
    y += 10;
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
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("No containers selected.", left, y + 8, { width: contentWidth });
  }

  for (const row of input.rows) {
    const cells = ownFleetPdfCells(row);
    doc.font("Helvetica").fontSize(7);
    const heights = cells.map((cell, index) => doc.heightOfString(cell || "—", { width: widths[index] - 6 }));
    const rowHeight = Math.max(16, ...heights) + 6;
    if (y + rowHeight > bottom) nextPage();
    let x = left;
    cells.forEach((cell, index) => {
      doc.font("Helvetica").fontSize(7).fillColor(INK);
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
