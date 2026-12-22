import PDFDocument from "pdfkit";
import { formatNairobiStamp } from "@/lib/dates";
import { dueClientSummary, dueShippingLineSummary, dueTotals, type DueGroup, type DueLine } from "@/lib/shipping-due";

export function shippingDuePdf(input: {
  number: string;
  printedAt: string;
  printedBy: string;
  fxRate: number;
  fxRateOn: string;
  lines: DueLine[];
  totalUsd: number;
  totalKsh: number;
  subtitle?: string;
}): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 28, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(16).text("Shipping Charges Due", { align: "left" });
  if (input.subtitle) {
    doc.moveDown(0.15);
    doc.fontSize(11).fillColor("#102033").text(input.subtitle);
  }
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
        line.containerBadge ? `${line.blNumber} ${line.containerBadge}` : line.blNumber,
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
  const money = (value: number) => value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  drawRow(
    ["", "", "", "", "", "", "", "", "", "Total", money(input.totalUsd), money(input.totalKsh)],
    true,
  );
  const summaryWidths = [160, 50, 80, 90];
  const drawSummaryRow = (cells: string[], bold = false, fill?: string) => {
    let x = 28;
    const height = 16;
    if (y > 560) {
      doc.addPage();
      y = 28;
    }
    if (fill) doc.rect(28, y - 2, summaryWidths.reduce((sum, width) => sum + width, 0), height).fill(fill);
    doc.fillColor("#102033").fontSize(8);
    doc.font(bold ? "Helvetica-Bold" : "Helvetica");
    cells.forEach((cell, index) => {
      doc.text(cell, x, y, { width: summaryWidths[index] - 4, height, ellipsis: true });
      x += summaryWidths[index];
    });
    y += height;
  };
  const drawSummary = (title: string, headers: string[], rows: DueGroup[], total: boolean) => {
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#102033").text(title, 28, y, { lineBreak: false });
    y += 14;
    drawSummaryRow(headers, true, "#e7f2fc");
    for (const row of rows) drawSummaryRow([row.label, String(row.files), money(row.usd), money(row.ksh)]);
    if (total) {
      const summed = dueTotals(input.lines);
      drawSummaryRow(["Total", String(rows.reduce((sum, row) => sum + row.files, 0)), money(summed.usd), money(summed.ksh)], true);
    }
    y += 8;
  };
  const clients = dueClientSummary(input.lines);
  const carriers = dueShippingLineSummary(input.lines);
  const tableHeight = (rows: number, total: boolean) => 14 + 16 * (1 + rows + (total ? 1 : 0)) + 8;
  const summaryHeight = 10 + 16 + tableHeight(clients.length, true) + tableHeight(carriers.length, false) + (input.lines.some((line) => line.flag) ? 20 : 0);
  y += 10;
  if (y + summaryHeight > 560) {
    doc.addPage();
    y = 28;
  }
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#102033").text("Summary", 28, y, { lineBreak: false });
  y += 16;
  drawSummary("By client", ["Client", "Files", "USD", "KSh"], clients, true);
  drawSummary("By shipping line", ["Shipping line", "Files", "USD", "KSh"], carriers, false);
  if (input.lines.some((line) => line.flag)) {
    doc.font("Helvetica").fontSize(8).fillColor("#b42318").text("Rows marked ! may be a double payment: the BL is listed twice, or DO Paid was already ticked.", 28, y + 4);
  }
  doc.end();
  return done;
}
