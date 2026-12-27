import { existsSync } from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { formatDisplayDate, formatNairobiDateTime, isoDate } from "@/lib/dates";

export const GATE_PASS_TITLE = "CARGOKING DELIVERY GATE PASS";
export const GATE_PASS_PAGE = { width: 595.28, height: 841.89, margin: 36 };

export type GatePassPdfLine = {
  blNumber: string;
  entryNumber?: string;
  container: string;
  consignee: string;
  destination: string;
  truck: string;
  driverPhone?: string;
  notes: string;
};

export type GatePassPdfInput = {
  reference: string;
  location: string;
  preparedAt: Date | string;
  preparedBy: string;
  notes: string;
  lines: GatePassPdfLine[];
};

const NAVY = "#12315c";
const INK = "#1b1f24";
const MUTED = "#5c6d80";
const HEAD = "#e7eef6";
const LINE = "#d5e1ee";
const COLS = [
  { key: "blNumber", label: "BL Number", weight: 0.95 },
  { key: "entryNumber", label: "Entry Number", weight: 0.85 },
  { key: "container", label: "Container", weight: 1.05 },
  { key: "consignee", label: "Consignee", weight: 1.1 },
  { key: "destination", label: "Destination", weight: 0.8 },
  { key: "truck", label: "Truck / Trailer", weight: 0.85 },
  { key: "driverPhone", label: "Driver Number", weight: 0.9 },
  { key: "notes", label: "Notes", weight: 0.5 },
] as const;

function logoPath(): string | null {
  const file = path.join(process.cwd(), "public", "brand", "logo.png");
  return existsSync(file) ? file : null;
}

function columnWidths(contentWidth: number): number[] {
  const sum = COLS.reduce((total, col) => total + col.weight, 0);
  const widths = COLS.map((col) => Math.floor((col.weight / sum) * contentWidth * 100) / 100);
  const used = widths.reduce((total, width) => total + width, 0);
  widths[widths.length - 1] = Math.round((widths[widths.length - 1] + (contentWidth - used)) * 100) / 100;
  return widths;
}

/** Portrait gate pass styled like the fuel slip: logo, title, reference, table, signatures. */
export function gatePassPdf(input: GatePassPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: GATE_PASS_PAGE.margin, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const left = GATE_PASS_PAGE.margin;
  const contentWidth = GATE_PASS_PAGE.width - GATE_PASS_PAGE.margin * 2;
  const bottom = GATE_PASS_PAGE.height - GATE_PASS_PAGE.margin;
  const widths = columnWidths(contentWidth);
  const logo = logoPath();
  const prepared = formatNairobiDateTime(input.preparedAt);
  const day = formatDisplayDate(isoDate(input.preparedAt));
  const notes = (input.notes || "").trim() || "Load in the order listed. Ground team to sign after loading.";
  let y = left;

  function drawHeader() {
    const top = left;
    if (logo) doc.image(logo, left, top, { fit: [58, 58] });
    doc.font("Helvetica-Bold").fontSize(14).fillColor(NAVY);
    doc.text(GATE_PASS_TITLE, left + 70, top + 10, { width: contentWidth - 70, lineBreak: false });
    doc.font("Helvetica").fontSize(9).fillColor(MUTED);
    doc.text("Loading plan for the ground team", left + 70, top + 30, { width: contentWidth - 70, lineBreak: false });
    y = top + 70;
    doc.moveTo(left, y).lineTo(left + contentWidth, y).strokeColor(LINE).lineWidth(1).stroke();
    y += 12;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("Reference", left, y, { lineBreak: false });
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("Location", left + contentWidth - 140, y, { width: 140, align: "right", lineBreak: false });
    y += 13;
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(input.reference, left, y, { lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY).text(input.location || "—", left + contentWidth - 180, y, { width: 180, align: "right", lineBreak: false });
    y += 16;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED);
    doc.text(`Prepared  ${prepared}  ·  ${input.preparedBy || "—"}`, left, y, { width: contentWidth });
    y += 18;
  }

  function drawColumns() {
    const height = 20;
    doc.save();
    doc.rect(left, y, contentWidth, height).fill(HEAD);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(8).fillColor(NAVY);
    let x = left;
    COLS.forEach((col, index) => {
      doc.text(col.label, x + 4, y + 6, { width: widths[index] - 8, lineBreak: false });
      x += widths[index];
    });
    y += height;
  }

  function nextPage() {
    doc.addPage({ size: "A4", margin: GATE_PASS_PAGE.margin });
    y = left;
    drawHeader();
    drawColumns();
  }

  function cellText(line: GatePassPdfLine, key: (typeof COLS)[number]["key"]): string {
    const value = (line[key] || "").trim();
    if (key === "notes") return value || "—";
    if (key === "container") return value || "Loose cargo";
    if (key === "driverPhone") return value || "—";
    return value || "—";
  }

  drawHeader();
  drawColumns();

  for (const line of input.lines) {
    doc.font("Helvetica").fontSize(8.5);
    const heights = COLS.map((col, index) => doc.heightOfString(cellText(line, col.key), { width: widths[index] - 8 }));
    const rowHeight = Math.max(18, ...heights) + 8;
    if (y + rowHeight > bottom - 150) nextPage();
    let x = left;
    doc.font("Helvetica").fontSize(8.5).fillColor(INK);
    COLS.forEach((col, index) => {
      doc.text(cellText(line, col.key), x + 4, y + 4, { width: widths[index] - 8 });
      x += widths[index];
    });
    doc.moveTo(left, y + rowHeight).lineTo(left + contentWidth, y + rowHeight).strokeColor(LINE).lineWidth(0.6).stroke();
    y += rowHeight;
  }

  if (y + 150 > bottom) nextPage();
  y += 16;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text("Load notes", left, y);
  y += 14;
  doc.font("Helvetica").fontSize(9).fillColor(INK).text(notes, left, y, { width: contentWidth });
  y += Math.max(16, doc.heightOfString(notes, { width: contentWidth })) + 10;
  doc.font("Helvetica").fontSize(8).fillColor("#3b6ea5");
  doc.text("Printing this gate pass does not mark the cargo delivered. Confirm Gate Out after loading.", left, y, { width: contentWidth });
  y += 28;

  const colW = (contentWidth - 24) / 2;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY);
  doc.text("Loading team", left, y);
  doc.text("Gate / security", left + colW + 24, y);
  y += 28;
  doc.moveTo(left, y).lineTo(left + colW, y).strokeColor(NAVY).lineWidth(1).stroke();
  doc.moveTo(left + colW + 24, y).lineTo(left + contentWidth, y).strokeColor(NAVY).lineWidth(1).stroke();
  y += 8;
  doc.font("Helvetica").fontSize(8).fillColor(MUTED);
  doc.text("Name, signature and date", left, y);
  doc.text("Name, signature and date", left + colW + 24, y);
  y += 22;
  const count = input.lines.length;
  doc.font("Helvetica").fontSize(8).fillColor(MUTED);
  doc.text(`${count} ${count === 1 ? "line" : "lines"}  ·  ${day}`, left, y);

  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i += 1) {
    doc.switchToPage(pages.start + i);
    const margins = doc.page.margins;
    doc.page.margins = { top: 0, left: 0, right: 0, bottom: 0 };
    doc.font("Helvetica").fontSize(8).fillColor(MUTED);
    doc.text(`${i + 1} / ${pages.count}`, left, GATE_PASS_PAGE.height - 24, { width: contentWidth, align: "right", lineBreak: false });
    doc.page.margins = margins;
  }

  doc.end();
  return done;
}
