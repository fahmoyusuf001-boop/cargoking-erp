import PDFDocument from "pdfkit";

export type DemoInvoiceSpec = {
  title?: string;
  blNumber: string;
  currency: "USD" | "KSH";
  lines: { label: string; amount: number }[];
  deposit?: number | null;
  total: number;
};

export function demoShippingInvoicePdf(spec: DemoInvoiceSpec): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk as Buffer));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(16).text(spec.title || "DEMO SHIPPING INVOICE", { align: "left" });
    doc.moveDown(0.4);
    doc.fontSize(11).text("CARGOKING EXPRESS LIMITED — DEMO ONLY");
    doc.text(`BL: ${spec.blNumber}`);
    doc.text(`Currency: ${spec.currency}`);
    doc.moveDown();
    for (const line of spec.lines) {
      doc.text(`${line.label}    ${spec.currency} ${line.amount.toFixed(2)}`);
    }
    if (spec.deposit != null) {
      doc.text(`Container Deposit Charges    ${spec.currency} ${spec.deposit.toFixed(2)}`);
    }
    doc.moveDown();
    doc.fontSize(13).text(`Invoice Total    ${spec.currency} ${spec.total.toFixed(2)}`);
    doc.end();
  });
}
