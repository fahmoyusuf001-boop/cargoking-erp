import PDFDocument from "pdfkit";
import { formatNairobiDateTime } from "@/lib/dates";
import { SPARES_PDF_HEADER, SPARES_STORE_NAME } from "@/lib/spares";
import { spareInspectionPdfFileName } from "@/lib/spares-jobs";

export async function truckInspectionPdf(input: {
  plate: string;
  driverName: string;
  driverPhone: string;
  odometerKm: number;
  inspectedByName: string;
  inspectedAt: Date;
  items: { label: string; status: string; note: string }[];
}): Promise<Buffer> {
  const fileName = spareInspectionPdfFileName({ plate: input.plate, inspectedAt: input.inspectedAt });
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: fileName.replace(/\.pdf$/i, ""), Author: SPARES_STORE_NAME } });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const headerLines = SPARES_PDF_HEADER.split("\n");
  doc.font("Helvetica-Bold").fontSize(13).fillColor("#12315c").text(headerLines[0] || SPARES_STORE_NAME, 40, 34);
  doc.font("Helvetica").fontSize(9).fillColor("#1b1f24");
  headerLines.slice(1).forEach((line, index) => doc.text(line, 40, 50 + index * 11));
  doc.font("Helvetica-Bold").fontSize(13).fillColor("#12315c").text(`Truck inspection ${input.plate}`, 40, 114);
  let y = 150;
  const line = (text: string) => {
    doc.font("Helvetica").fontSize(10).fillColor("#1b1f24").text(text, 40, y, { width: 515 });
    y += 16;
  };
  line(`Truck: ${input.plate}`);
  line(`Driver: ${input.driverName} · ${input.driverPhone || "—"}`);
  line(`Odometer: ${input.odometerKm.toLocaleString("en-KE")} km`);
  line(`Inspected by ${input.inspectedByName} · ${formatNairobiDateTime(input.inspectedAt)}`);
  y += 8;
  for (const item of input.items) {
    if (y > 760) {
      doc.addPage();
      y = 40;
    }
    line(`${item.label}: ${item.status}${item.note ? ` · ${item.note}` : ""}`);
  }
  doc.end();
  return done;
}
