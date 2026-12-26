import PDFDocument from "pdfkit";
import { PROFIT_PRIVATE, type ProfitBill, type ProfitClientTotal } from "@/lib/profit";

const TRIBUTE = "© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne";

function money(value: number): string {
  return value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function profitPdf(input: { client: string; period: string; rate: number; rows: ProfitBill[]; totals: ProfitClientTotal[]; grand: { costKsh: number; chargedKsh: number; profitKsh: number } }): Promise<Buffer> {
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape", bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111111").text("CARGOKING EXPRESS LIMITED", { align: "left" });
  doc.font("Helvetica-Bold").fontSize(14).text("Profit & Loss");
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#8a1c1c").text(PROFIT_PRIVATE);
  doc.fillColor("#333333").font("Helvetica").fontSize(9);
  doc.text(`Client: ${input.client}`);
  doc.text(`Period: ${input.period}`);
  doc.text(`USD rate used: 1 USD = ${input.rate} KSh`);
  doc.moveDown(0.4);
  for (const row of input.rows) {
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#102040").text(`${row.blNumber} · ${row.consignee} · ${row.date || "—"}`);
    doc.font("Helvetica").fontSize(8).fillColor("#333333");
    for (const line of row.lines) {
      const original = line.currency === "USD" ? `USD ${money(line.original)} @ ${line.rate}` : `KSh ${money(line.original)}`;
      doc.text(`${line.label}: ${original} = KSh ${money(line.ksh)}`);
    }
    const charged = row.chargedKsh == null ? "Not billed" : `KSh ${money(row.chargedKsh)}`;
    const profit = row.profitKsh == null ? "—" : `KSh ${money(row.profitKsh)}${row.margin == null ? "" : ` (${row.margin}%)`}`;
    doc.text(`Cost KSh ${money(row.costKsh)} · Charged ${charged} · Profit/Loss ${profit}`);
    doc.moveDown(0.3);
  }
  doc.moveDown(0.4);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#111111").text("Client totals");
  for (const total of input.totals) {
    doc.font("Helvetica").fontSize(9).text(`${total.client}: cost KSh ${money(total.costKsh)} · charged KSh ${money(total.chargedKsh)} · net KSh ${money(total.profitKsh)} · not billed ${total.unbilled}`);
  }
  doc.font("Helvetica-Bold").text(`Grand total: cost KSh ${money(input.grand.costKsh)} · charged KSh ${money(input.grand.chargedKsh)} · net KSh ${money(input.grand.profitKsh)}`);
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
