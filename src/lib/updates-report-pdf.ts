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
  containers: { number: string; sizeType: string; discharge: string }[];
};

type Spot = { page: PDFKit.PDFPage; x: number; y: number; w: number; h: number };

type ReportDoc = PDFKit.PDFDocument & {
  addNamedDestination(name: string, type?: string, x?: number | null, y?: number | null, zoom?: number | null): void;
};

const WITH_DAYS = [58, 78, 58, 74, 100, 60, 70, 58, 42, 62, 48, 78];
const WITHOUT_DAYS = [58, 78, 58, 74, 142, 60, 70, 58, 62, 48, 78];

export function updatesReportPdf(input: { title: string; subtitle: string; rows: ReportRow[]; grouped: boolean }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 28, bufferPages: true }) as ReportDoc;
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

  const rowSpots: Spot[] = [];
  const boxSpots: Spot[] = [];
  const backSpots: Spot[] = [];
  let lastHeading = "";
  input.rows.forEach((row, index) => {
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
    const height = Math.max(14, ...cells.map((cell, cellIndex) => doc.heightOfString(cell || "—", { width: widths[cellIndex] - 4 })));
    if (doc.y + height > bottom) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    let x = left;
    cells.forEach((cell, cellIndex) => {
      if (cellIndex === 3) {
        doc.fillColor("#12315c").text(cell || "—", x, y, { width: widths[cellIndex] - 4, underline: true });
        const textWidth = Math.min(widths[cellIndex] - 4, Math.max(28, doc.widthOfString(cell || "—")));
        rowSpots.push({ page: doc.page, x, y, w: textWidth, h: height });
        doc.addNamedDestination(`r${index}`, "XYZ", left, Math.max(28, y - 2), null);
      } else {
        doc.fillColor("#1b1f24").text(cell || "—", x, y, { width: widths[cellIndex] - 4 });
      }
      x += widths[cellIndex];
    });
    const line = y + height + 3;
    doc.moveTo(left, line).lineTo(814, line).strokeColor("#e1e5ea").stroke();
    doc.y = line + 3;
  });

  if (input.rows.length) {
    const mini = [220, 180, 160];
    const miniHead = ["Container number", "Size/type", "Discharge date"];
    function ensure(room: number) {
      if (doc.y + room > bottom) doc.addPage();
    }
    ensure(70);
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#12315c").text("Containers", left, doc.y, { width: 760 });
    doc.moveDown(0.5);
    input.rows.forEach((row, index) => {
      const lines = row.containers.length ? row.containers : [{ number: "—", sizeType: "—", discharge: "—" }];
      ensure(18 + 16 + 18 + lines.length * 16);
      const headY = doc.y;
      doc.addNamedDestination(`c${index}`, "XYZ", left, Math.max(28, headY - 2), null);
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#12315c").text(row.bl, left, headY, { width: 520 });
      boxSpots.push({ page: doc.page, x: left, y: headY, w: Math.max(40, doc.widthOfString(row.bl)), h: 16 });
      const backY = headY + 16;
      doc.font("Helvetica").fontSize(9);
      const back = "Back to list";
      const backW = doc.widthOfString(back) + 6;
      doc.fillColor("#12315c").text(back, left, backY, { width: backW, underline: true });
      backSpots.push({ page: doc.page, x: left, y: backY, w: backW, h: 14 });
      doc.y = backY + 16;
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#12315c");
      let col = left;
      const labelY = doc.y;
      miniHead.forEach((label, labelIndex) => {
        doc.text(label, col, labelY, { width: mini[labelIndex] - 6 });
        col += mini[labelIndex];
      });
      const rule = labelY + 12;
      doc.moveTo(left, rule).lineTo(left + mini.reduce((sum, width) => sum + width, 0), rule).strokeColor("#c5d0dc").stroke();
      doc.y = rule + 4;
      doc.font("Helvetica").fontSize(8).fillColor("#1b1f24");
      for (const item of lines) {
        ensure(16);
        const rowY = doc.y;
        const values = [item.number || "—", item.sizeType || "—", item.discharge || "—"];
        let cellX = left;
        values.forEach((value, valueIndex) => {
          doc.text(value, cellX, rowY, { width: mini[valueIndex] - 6 });
          cellX += mini[valueIndex];
        });
        const rowLine = rowY + 12;
        doc.moveTo(left, rowLine).lineTo(left + mini.reduce((sum, width) => sum + width, 0), rowLine).strokeColor("#e1e5ea").stroke();
        doc.y = rowLine + 3;
      }
      doc.moveDown(0.7);
    });
  }

  function jump(from: Spot, to: Spot) {
    const dest = [to.page.dictionary, "XYZ", null, to.page.height - Math.max(28, to.y - 2), null];
    const action = doc.ref({ S: "GoTo", D: dest });
    action.end(null);
    const saved = doc.page;
    doc.page = from.page;
    doc.annotate(from.x, from.y, from.w, from.h, { Subtype: "Link", Dest: dest, A: action } as PDFKit.Mixins.AnnotationOption);
    doc.page = saved;
  }
  input.rows.forEach((_, index) => {
    jump(rowSpots[index], boxSpots[index]);
    jump(backSpots[index], rowSpots[index]);
  });

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    const page = doc.switchToPage(index);
    const bottomMargin = page.margins.bottom;
    page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor("#667").text(`Page ${index + 1} of ${range.count}`, left, 575, { width: 786, align: "right", lineBreak: false });
    page.margins.bottom = bottomMargin;
  }
  doc.end();
  return done;
}
