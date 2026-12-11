import PDFDocument from "pdfkit";

export type ReportRow = {
  received: string;
  consignee: string;
  client: string;
  bl: string;
  goods: string;
  vessel: string;
  cargo: string;
  eta: string;
  days: string;
  status: string;
  storage: string;
  station: string;
  heading?: string;
};

const WITH_DAYS = [58, 78, 58, 74, 100, 60, 70, 58, 42, 62, 48, 78];
const WITHOUT_DAYS = [58, 78, 58, 74, 142, 60, 70, 58, 62, 48, 78];

export function updatesReportPdf(input: { title: string; subtitle: string; rows: ReportRow[]; grouped: boolean }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 28, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const widths = input.grouped ? WITH_DAYS : WITHOUT_DAYS;
  const headers = input.grouped
    ? ["Received", "Consignee", "Client", "BL", "Description of Goods", "Vessel", "Cargo", "ETA", "Days since discharge", "Status", "Storage", "Station of Clearance"]
    : ["Received", "Consignee", "Client", "BL", "Description of Goods", "Vessel", "Cargo", "ETA", "Status", "Storage", "Station of Clearance"];
  const left = 28;
  const bottom = 560;

  function drawHeader() {
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#12315c");
    let x = left;
    const y = doc.y;
    headers.forEach((label, index) => {
      doc.text(label, x, y, { width: widths[index] - 4 });
      x += widths[index];
    });
    const line = y + 22;
    doc.moveTo(left, line).lineTo(814, line).strokeColor("#c5d0dc").stroke();
    doc.y = line + 4;
    doc.fillColor("#1b1f24");
  }

  doc.font("Helvetica-Bold").fontSize(14).fillColor("#12315c").text(input.title, { align: "left" });
  doc.font("Helvetica").fontSize(10).fillColor("#445").text(input.subtitle);
  doc.moveDown(0.4);
  drawHeader();

  let lastHeading = "";
  for (const row of input.rows) {
    if (input.grouped && row.heading && row.heading !== lastHeading) {
      if (doc.y > bottom - 36) {
        doc.addPage();
        drawHeader();
      }
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#12315c").text(row.heading, left, doc.y, { width: 760 });
      doc.moveDown(0.2);
      lastHeading = row.heading;
    }
    const cells = input.grouped
      ? [row.received, row.consignee, row.client, row.bl, row.goods, row.vessel, row.cargo, row.eta, row.days, row.status, row.storage, row.station]
      : [row.received, row.consignee, row.client, row.bl, row.goods, row.vessel, row.cargo, row.eta, row.status, row.storage, row.station];
    doc.font("Helvetica").fontSize(8);
    const height = Math.max(14, ...cells.map((cell, index) => doc.heightOfString(cell || "—", { width: widths[index] - 4 })));
    if (doc.y + height > bottom) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    let x = left;
    cells.forEach((cell, index) => {
      doc.fillColor("#1b1f24").text(cell || "—", x, y, { width: widths[index] - 4 });
      x += widths[index];
    });
    const line = y + height + 3;
    doc.moveTo(left, line).lineTo(814, line).strokeColor("#e1e5ea").stroke();
    doc.y = line + 3;
  }

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(index);
    doc.font("Helvetica").fontSize(8).fillColor("#667").text(`Page ${index + 1} of ${range.count}`, left, 575, { width: 786, align: "right" });
  }
  doc.end();
  return done;
}
