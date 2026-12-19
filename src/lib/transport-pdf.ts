import PDFDocument from "pdfkit";
import { formatDisplayDate } from "@/lib/dates";

const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";

export type TripStatementRow = {
  date: string | null;
  truck: string;
  container: string;
  blNumber: string;
  client: string;
  destination: string;
  base: number;
  extra: number;
  fuel: number;
  net: number;
  due: string | null;
  emptyReturn?: string;
};

function money(value: number): string {
  return value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function tripStatementPdf(input: { owner: string; from: string; to: string; rows: TripStatementRow[] }): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape", bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const period = `${formatDisplayDate(input.from)} to ${formatDisplayDate(input.to)}`;
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111111").text("CARGOKING EXPRESS LIMITED");
  doc.font("Helvetica-Bold").fontSize(14).text("Trip statement");
  doc.font("Helvetica").fontSize(10).fillColor("#333333").text(`Owner: ${input.owner}`);
  doc.text(`Period: ${period} (Nairobi)`);
  doc.moveDown(0.4);
  const columns = [
    { title: "Loaded", width: 50, value: (row: TripStatementRow) => formatDisplayDate(row.date) },
    { title: "Truck", width: 58, value: (row: TripStatementRow) => row.truck },
    { title: "Container", width: 66, value: (row: TripStatementRow) => row.container },
    { title: "Empty return", width: 108, value: (row: TripStatementRow) => row.emptyReturn || "—" },
    { title: "BL", width: 62, value: (row: TripStatementRow) => row.blNumber },
    { title: "Client", width: 54, value: (row: TripStatementRow) => row.client },
    { title: "Destination", width: 58, value: (row: TripStatementRow) => row.destination },
    { title: "Base", width: 54, value: (row: TripStatementRow) => money(row.base) },
    { title: "Extra", width: 50, value: (row: TripStatementRow) => money(row.extra) },
    { title: "Fuel", width: 50, value: (row: TripStatementRow) => money(row.fuel) },
    { title: "Net owed", width: 60, value: (row: TripStatementRow) => money(row.net) },
    { title: "Due", width: 50, value: (row: TripStatementRow) => formatDisplayDate(row.due) },
  ];
  const drawHeader = () => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#102040");
    let x = 36;
    const y = doc.y;
    for (const column of columns) {
      doc.text(column.title, x, y, { width: column.width, lineBreak: false });
      x += column.width;
    }
    doc.moveDown(0.8);
    doc.moveTo(36, doc.y).lineTo(doc.page.width - 36, doc.y).strokeColor("#ccd3dc").stroke();
    doc.moveDown(0.3);
  };
  drawHeader();
  doc.font("Helvetica").fontSize(8).fillColor("#333333");
  for (const row of input.rows) {
    if (doc.y > doc.page.height - 70) {
      doc.addPage();
      drawHeader();
      doc.font("Helvetica").fontSize(8).fillColor("#333333");
    }
    let x = 36;
    const y = doc.y;
    for (const column of columns) {
      doc.text(column.value(row), x, y, { width: column.width - 4, lineBreak: false });
      x += column.width;
    }
    doc.moveDown(0.7);
  }
  if (!input.rows.length) doc.text("No trips in this month.");
  const totals = input.rows.reduce(
    (sum, row) => ({ base: sum.base + row.base, extra: sum.extra + row.extra, fuel: sum.fuel + row.fuel, net: sum.net + row.net }),
    { base: 0, extra: 0, fuel: 0, net: 0 },
  );
  doc.moveDown(0.6);
  const totalY = doc.y;
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#111111");
  doc.text(`Totals: ${input.rows.length} trips · base KSh ${money(totals.base)} · extra KSh ${money(totals.extra)} · fuel deducted KSh ${money(totals.fuel)} · net owed KSh ${money(totals.net)}`, 36, totalY, { width: doc.page.width - 72 });
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    doc.font("Helvetica").fontSize(8).fillColor("#445566");
    doc.text(`Page ${index + 1} of ${range.count}`, 36, doc.page.height - 36, { width: doc.page.width - 72, align: "right", lineBreak: false });
    doc.text(TRIBUTE, 36, doc.page.height - 22, { width: doc.page.width - 72, align: "center", lineBreak: false });
  }
  doc.end();
  return done;
}

export type PaidTripRow = {
  date: string | null;
  truck: string;
  container: string;
  blNumber: string;
  client: string;
  owner: string;
  destination: string;
  paidAmount: number;
  paidOn: string | null;
  mode: string;
  reference: string;
  paidBy: string;
  emptyReturn?: string;
};

export function paidTripsPdf(input: { from: string; to: string; rows: PaidTripRow[] }): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape", bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111111").text("CARGOKING EXPRESS LIMITED");
  doc.font("Helvetica-Bold").fontSize(14).text("Paid trips");
  doc.font("Helvetica").fontSize(10).fillColor("#333333").text(`${formatDisplayDate(input.from)} to ${formatDisplayDate(input.to)} (Nairobi)`);
  doc.moveDown(0.4);
  const columns: { title: string; width: number; value: (row: PaidTripRow) => string }[] = [
    { title: "Loaded", width: 46, value: (row) => formatDisplayDate(row.date) },
    { title: "Truck", width: 58, value: (row) => row.truck },
    { title: "Container", width: 62, value: (row) => row.container },
    { title: "Empty return", width: 78, value: (row) => row.emptyReturn || "—" },
    { title: "BL", width: 56, value: (row) => row.blNumber },
    { title: "Client", width: 46, value: (row) => row.client },
    { title: "Owner", width: 58, value: (row) => row.owner },
    { title: "Destination", width: 52, value: (row) => row.destination },
    { title: "Amount paid", width: 52, value: (row) => money(row.paidAmount) },
    { title: "Paid date", width: 46, value: (row) => formatDisplayDate(row.paidOn) },
    { title: "Mode", width: 42, value: (row) => row.mode },
    { title: "Reference", width: 54, value: (row) => row.reference },
    { title: "Paid by", width: 46, value: (row) => row.paidBy },
  ];
  const drawHeader = () => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#102040");
    let x = 36;
    const y = doc.y;
    for (const column of columns) {
      doc.text(column.title, x, y, { width: column.width, lineBreak: false });
      x += column.width;
    }
    doc.moveDown(0.8);
    doc.moveTo(36, doc.y).lineTo(doc.page.width - 36, doc.y).strokeColor("#ccd3dc").stroke();
    doc.moveDown(0.3);
  };
  drawHeader();
  doc.font("Helvetica").fontSize(8).fillColor("#333333");
  for (const row of input.rows) {
    if (doc.y > doc.page.height - 70) {
      doc.addPage();
      drawHeader();
      doc.font("Helvetica").fontSize(8).fillColor("#333333");
    }
    let x = 36;
    const y = doc.y;
    for (const column of columns) {
      doc.text(column.value(row), x, y, { width: column.width - 4, lineBreak: false });
      x += column.width;
    }
    doc.moveDown(0.7);
  }
  if (!input.rows.length) doc.text("No paid trips in this month.");
  const total = input.rows.reduce((sum, row) => sum + row.paidAmount, 0);
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#111111").text(`Total paid: KSh ${money(total)} · ${input.rows.length} trips`);
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    doc.font("Helvetica").fontSize(8).fillColor("#445566");
    doc.text(`Page ${index + 1} of ${range.count}`, 36, doc.page.height - 36, { width: doc.page.width - 72, align: "right", lineBreak: false });
    doc.text(TRIBUTE, 36, doc.page.height - 22, { width: doc.page.width - 72, align: "center", lineBreak: false });
  }
  doc.end();
  return done;
}
