import PDFDocument from "pdfkit";
import { formatNairobiStamp } from "@/lib/dates";
import type { DueLine } from "@/lib/shipping-due";

export function shippingDuePdf(input: {
  number: string;
  printedAt: string;
  printedBy: string;
  fxRate: number;
  fxRateOn: string;
  lines: DueLine[];
  totalUsd: number;
  totalKsh: number;
}): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 28, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(16).text("Shipping Charges Due", { align: "left" });
  doc.moveDown(0.3);
  doc.fontSize(9).fillColor("#333333").text(`Printout ${input.number}    Printed ${input.printedAt}    Printed by ${input.printedBy}`);
  doc.text(`Exchange rate 1 USD = ${input.fxRate} KSh, rate date ${input.fxRateOn}`);
  doc.moveDown(0.6);
  const headers = ["#", "Consignee", "Client", "BL No.", "Goods", "Shipping line", "Containers", "Charge", "Approved by", "Approved at", "USD", "KSh"];
  const widths = [18, 62, 48, 55, 70, 58, 80, 58, 58, 55, 48, 48];
  let y = doc.y;
  const drawRow = (cells: string[], bold = false, fill?: string) => {
    let x = 28;
    const height = 16;
    if (y > 540) {
      doc.addPage();
      y = 28;
    }
    if (fill) doc.rect(28, y - 2, widths.reduce((sum, width) => sum + width, 0), height).fill(fill);
    doc.fillColor("#102033").fontSize(7);
    if (bold) doc.font("Helvetica-Bold");
    else doc.font("Helvetica");
    cells.forEach((cell, index) => {
      doc.text(cell, x, y, { width: widths[index] - 4, height, ellipsis: true });
      x += widths[index];
    });
    y += height;
  };
  drawRow(headers, true, "#e7f2fc");
  input.lines.forEach((line, index) => {
    drawRow(
      [
        String(index + 1),
        line.consignee,
        line.client,
        line.blNumber,
        line.goods,
        line.shippingLine,
        line.containersLabel,
        line.flag ? `${line.charge} !` : line.charge,
        line.approvedBy,
        formatNairobiStamp(line.approvedAt),
        line.usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        line.ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      ],
      false,
      line.flag ? "#fdecec" : undefined,
    );
  });
  drawRow(
    ["", "", "", "", "", "", "", "", "", "Total", input.totalUsd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), input.totalKsh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })],
    true,
  );
  if (input.lines.some((line) => line.flag)) {
    doc.font("Helvetica").fontSize(8).fillColor("#b42318").text("Rows marked ! may be a double payment: the BL is listed twice, or DO Paid was already ticked.", 28, y + 8);
  }
  doc.end();
  return done;
}
