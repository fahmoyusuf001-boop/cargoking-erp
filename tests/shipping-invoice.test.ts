import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";
import { demoShippingInvoicePdf } from "../src/lib/demo-shipping-invoice";
import { linesFromPositionedText } from "../src/lib/pdf-layout";
import {
  compareShippingInvoice,
  invoiceCheckNeedsAck,
  parseShippingInvoiceText,
} from "../src/lib/shipping-invoice";
import { extractShippingInvoiceText } from "../src/server/shipping-invoice-extract";

const withDeposit = `
DEMO SHIPPING INVOICE
BL: DEMOBL-FRESH
Currency: USD
Ocean freight and local charges    USD 80.00
Container Deposit Charges    USD 20.00
Invoice Total    USD 100.00
`;

const noDeposit = `
TAX INVOICE
Ocean Freight KES 18,000.00
Documentation KES 2,000.00
Grand Total KES 20,000.00
`;

const unclearDeposit = `
Shipping Invoice
Container Deposit Charges
See attached schedule
Invoice Total USD 250.00
`;

function pdfWithColumns(rows: { text: string; x: number; y: number }[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk as Buffer));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(10);
    for (const row of rows) doc.text(row.text, row.x, row.y, { lineBreak: false });
    doc.end();
  });
}

describe("shipping invoice parse and compare", () => {
  it("reads the total and container deposit, and expects total minus deposit", () => {
    const parsed = parseShippingInvoiceText(withDeposit, "USD");
    expect(parsed.readable).toBe(true);
    expect(parsed.total).toBe(100);
    expect(parsed.depositStatus).toBe("FOUND");
    expect(parsed.deposit).toBe(20);
    expect(parsed.currency).toBe("USD");
    const check = compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "USD", fxRate: 135 });
    expect(check.status).toBe("MATCH");
    expect(check.expected).toBe(80);
    expect(check.flagged).toBe(false);
  });

  it("treats a missing deposit as the full invoice total, not as an unread deposit", () => {
    const parsed = parseShippingInvoiceText(noDeposit, "KSH");
    expect(parsed.depositStatus).toBe("ABSENT");
    expect(parsed.currency).toBe("KSH");
    const match = compareShippingInvoice({ parsed, typedAmount: 20000, typedCurrency: "KSH", fxRate: 135 });
    expect(match.status).toBe("MATCH");
    const mismatch = compareShippingInvoice({ parsed, typedAmount: 18000, typedCurrency: "KSH", fxRate: 135 });
    expect(mismatch.status).toBe("MISMATCH");
    expect(mismatch.invoiceTotal).toBe(20000);
    expect(mismatch.invoiceDeposit).toBe(0);
    expect(mismatch.expected).toBe(20000);
    expect(mismatch.difference).toBe(-2000);
  });

  it("does not treat an unread deposit as absent", () => {
    const parsed = parseShippingInvoiceText(unclearDeposit, "USD");
    expect(parsed.depositStatus).toBe("UNCLEAR");
    const check = compareShippingInvoice({ parsed, typedAmount: 250, typedCurrency: "USD", fxRate: 135 });
    expect(check.status).toBe("DEPOSIT_UNCLEAR");
    expect(check.flagged).toBe(true);
    expect(check.status).not.toBe("MATCH");
  });

  it("never treats an unreadable invoice as a match", () => {
    const parsed = parseShippingInvoiceText("   ", "USD");
    const check = compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "USD", fxRate: 135 });
    expect(check.status).toBe("UNREADABLE");
    expect(check.flagged).toBe(true);
    expect(invoiceCheckNeedsAck(check.status)).toBe(true);
  });

  it("matches a KSH payment that records the USD invoice amount, and still converts a KSH equivalent", () => {
    const parsed = parseShippingInvoiceText(withDeposit, "USD");
    const sameNumber = compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "KSH", fxRate: 135 });
    expect(sameNumber.status).toBe("MATCH");
    expect(sameNumber.expected).toBe(80);
    expect(sameNumber.conversionNote).toMatch(/invoice amount in USD/i);
    const wrong = compareShippingInvoice({ parsed, typedAmount: 70, typedCurrency: "KSH", fxRate: 135 });
    expect(wrong.status).toBe("MISMATCH");
    expect(wrong.expected).toBe(10800);
    const converted = compareShippingInvoice({ parsed, typedAmount: 10800, typedCurrency: "KSH", fxRate: 135 });
    expect(converted.status).toBe("MATCH");
    expect(converted.conversionNote).toMatch(/1 USD = 135 KSH/);
  });

  it("accepts a whole-dollar USD amount rounded up or down, and warns on a larger difference", () => {
    const parsed = parseShippingInvoiceText(`
Gulf Badr
Container Deposits USD 1,000.00
Total estimated charges USD 1,434.80
`, "USD");
    expect(parsed.total).toBe(1434.8);
    expect(parsed.deposit).toBe(1000);
    const down = compareShippingInvoice({ parsed, typedAmount: 434, typedCurrency: "USD", fxRate: 135 });
    const up = compareShippingInvoice({ parsed, typedAmount: 435, typedCurrency: "USD", fxRate: 135 });
    const exact = compareShippingInvoice({ parsed, typedAmount: 434.8, typedCurrency: "USD", fxRate: 135 });
    const far = compareShippingInvoice({ parsed, typedAmount: 436, typedCurrency: "USD", fxRate: 135 });
    expect(down.status).toBe("MATCH");
    expect(up.status).toBe("MATCH");
    expect(exact.status).toBe("MATCH");
    expect(far.status).toBe("MISMATCH");
    expect(up.note).toMatch(/whole-dollar/i);

    const cents = parseShippingInvoiceText("Invoice Total USD 1,980.20", "USD");
    expect(compareShippingInvoice({ parsed: cents, typedAmount: 1981, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
    expect(compareShippingInvoice({ parsed: cents, typedAmount: 1980, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
    expect(compareShippingInvoice({ parsed: cents, typedAmount: 1982, typedCurrency: "USD", fxRate: 135 }).status).toBe("MISMATCH");
  });

  it("does not let whole-dollar rounding turn an unreadable or uncertain invoice into a match", () => {
    const unreadable = parseShippingInvoiceText("   ", "USD");
    expect(compareShippingInvoice({ parsed: unreadable, typedAmount: 435, typedCurrency: "USD", fxRate: 135 }).status).toBe("UNREADABLE");
    const unclear = parseShippingInvoiceText(unclearDeposit, "USD");
    expect(compareShippingInvoice({ parsed: unclear, typedAmount: 250, typedCurrency: "USD", fxRate: 135 }).status).toBe("DEPOSIT_UNCLEAR");
  });

  it("does not use a KES total that OCR turned into a dollar amount", () => {
    const parsed = parseShippingInvoiceText(`
DIAMOND SHIPPING
CONTAINER DEPOSIT USD 5,000.00 675,000.00
Grand Total 6,411.20 865,467.20
OCR noise $39,867.20
Grand Total KSH 839,867.20
`, "USD");
    expect(parsed.total).toBe(6411.2);
    expect(parsed.deposit).toBe(5000);
    expect(compareShippingInvoice({ parsed, typedAmount: 1411.2, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("treats KES as KSH", () => {
    const parsed = parseShippingInvoiceText(noDeposit, "KSH");
    expect(parsed.currency).toBe("KSH");
  });

  it("extracts text from a generated shipping invoice PDF", async () => {
    const bytes = await demoShippingInvoicePdf({
      blNumber: "DEMOBL-FRESH",
      currency: "USD",
      lines: [{ label: "Ocean freight and local charges", amount: 80 }],
      deposit: 20,
      total: 100,
    });
    const extracted = await extractShippingInvoiceText({ bytes, mimeType: "application/pdf", fileName: "invoice.pdf" });
    expect(extracted.readable).toBe(true);
    const parsed = parseShippingInvoiceText(extracted.text, "USD");
    expect(parsed.total).toBe(100);
    expect(parsed.deposit).toBe(20);
    const check = compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "USD", fxRate: 135 });
    expect(check.status).toBe("MATCH");
  });
});

describe("carrier invoice layouts", () => {
  it("reads Maersk USD Total Payable Amount and ignores DKK tax reporting and deposit tariffs", () => {
    const parsed = parseShippingInvoiceText(`
MAERSK
Invoice No: 7612345678
Ocean Freight USD 496.00
Documentation USD 100.00
Total Payable Amount USD 596.00
Tax reporting
Total in DKK 4,174.68
Terms and conditions
CONTAINER DEPOSIT TARIFF
20 DRY USD 1,000.00
40 DRY USD 2,000.00
`, "USD");
    expect(parsed.total).toBe(596);
    expect(parsed.currency).toBe("USD");
    expect(parsed.depositStatus).toBe("ABSENT");
    expect(compareShippingInvoice({ parsed, typedAmount: 596, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("reads the COSCO USD column and the charged deposit, not the KES column", () => {
    const parsed = parseShippingInvoiceText(`
COSCO SHIPPING
Invoice No: COSU998877
Description                 USD          KES
Ocean Freight               434.80       56,524.00
Container Deposit         1,000.00      130,000.00
Total                     1,434.80      186,524.00
`, "USD");
    expect(parsed.total).toBe(1434.8);
    expect(parsed.deposit).toBe(1000);
    expect(parsed.depositStatus).toBe("FOUND");
    expect(compareShippingInvoice({ parsed, typedAmount: 434.8, typedCurrency: "USD", fxRate: 135 }).expected).toBe(434.8);
  });

  it("reads Gulf Badr concatenated columns, the standalone total, and ignores the year", () => {
    const parsed = parseShippingInvoiceText(`
GULF BADAR
Invoice Date 27/12/2026
2 2,000.002.0001,000.00Container Deposits N
Documentation 570.40
2,570.40
USDEquivalent in KSH
334,152.00
`, "USD");
    expect(parsed.total).toBe(2570.4);
    expect(parsed.deposit).toBe(2000);
    expect(parsed.currency).toBe("USD");
    expect(compareShippingInvoice({ parsed, typedAmount: 570.4, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("reads a CMA CGM total from the next line and ignores the exchange rate", () => {
    const parsed = parseShippingInvoiceText(`
CMA CGM
Invoice No: CMD123
Ocean Freight USD 431.00
Total Amount:
USD 431.00
Exchange Rate 130.344108
`, "USD");
    expect(parsed.total).toBe(431);
    expect(parsed.total).not.toBe(4108);
  });

  it("sums several CMA CGM invoices in one PDF", () => {
    const parsed = parseShippingInvoiceText(`
Invoice No: CMD1001
THC USD 431.00
Total Amount: USD 431.00
Invoice No: CMD1002
Documentation USD 81.20
Total Amount: USD 81.20
Invoice No: CMD1003
Seal fee USD 40.00
Total Amount: USD 40.00
`, "USD");
    expect(parsed.invoiceCount).toBe(3);
    expect(parsed.total).toBe(552.2);
    expect(compareShippingInvoice({ parsed, typedAmount: 552.2, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("reads the MSC grand total instead of a single charge line", () => {
    const parsed = parseShippingInvoiceText(`
MSC
Invoice No: MSC9988
THC USD 100.00
Ocean Freight USD 231.00
Grand Total USD 331.00
`, "USD");
    expect(parsed.total).toBe(331);
    expect(compareShippingInvoice({ parsed, typedAmount: 331, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("reads Rais USD amounts instead of KES equivalents", () => {
    const parsed = parseShippingInvoiceText(`
RAIS SHIPPING
Currency USD
Ocean Freight 427.00
Container Deposit 1,000.00
Total Amount USD 1,427.00
Equivalent in KES 185,510.00
KES deposit equivalent 135,000.00
`, "USD");
    expect(parsed.total).toBe(1427);
    expect(parsed.deposit).toBe(1000);
    expect(parsed.currency).toBe("USD");
  });

  it("does not treat a PIL terms deposit mention as an unread charged deposit", () => {
    const parsed = parseShippingInvoiceText(`
PIL
Invoice No: PIL4455
Ocean Freight USD 80.00
Grand Total USD 80.00
Terms: container deposit tariff applies on empty return.
`, "USD");
    expect(parsed.total).toBe(80);
    expect(parsed.depositStatus).not.toBe("UNCLEAR");
    expect(compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "USD", fxRate: 135 }).status).toBe("MATCH");
  });

  it("ignores a Blue Funnel M-Pesa paybill and reads the payable total", () => {
    const parsed = parseShippingInvoiceText(`
BLUE FUNNEL
Invoice No: BF1001
Paybill 600100
Account 1
Ocean Freight USD 245.00
Total Payable Amount USD 245.00
`, "USD");
    expect(parsed.total).toBe(245);
    expect(parsed.deposit).not.toBe(600100);
    expect(parsed.depositStatus).toBe("ABSENT");
  });

  it("does not subtract an ONE deposit note that is outside the grand total", () => {
    const parsed = parseShippingInvoiceText(`
OCEAN NETWORK EXPRESS
Invoice No: ONE7788
Ocean Freight USD 1,250.00
GRAND TOTAL AMOUNT IN USD 1,250.00
SUBJECT TO CONTAINER DEPOSIT AMOUNT USD 11,000
`, "USD");
    expect(parsed.total).toBe(1250);
    expect(parsed.depositStatus).toBe("EXCLUDED");
    const check = compareShippingInvoice({ parsed, typedAmount: 1250, typedCurrency: "USD", fxRate: 135 });
    expect(check.expected).toBe(1250);
    expect(check.expected).toBeGreaterThan(0);
    expect(check.status).toBe("MATCH");
    expect(check.note).toMatch(/not subtracted|listed separately/i);
  });

  it("keeps working Hapag-Lloyd, ONE and Adelcus layouts", () => {
    const hapag = parseShippingInvoiceText(`
Hapag-Lloyd
Invoice No: HL9981
Ocean Freight USD 450.00
Total Amount USD 450.00
`, "USD");
    expect(hapag.total).toBe(450);
    const one = parseShippingInvoiceText(`
ONE
Invoice No: ONE1002
Documentation USD 75.00
GRAND TOTAL AMOUNT IN USD 75.00
`, "USD");
    expect(one.total).toBe(75);
    const adelcus = parseShippingInvoiceText(`
ADELCUS
Invoice No: AD2201
Local charges KES 18,500.00
Invoice Total KES 18,500.00
`, "KSH");
    expect(adelcus.total).toBe(18500);
    expect(adelcus.currency).toBe("KSH");
  });

  it("flags a scan-like page with no payable total as unreadable", () => {
    const parsed = parseShippingInvoiceText("blurry photo 12 2026 pay 1", "USD");
    expect(parsed.readable).toBe(false);
    expect(compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "USD", fxRate: 135 }).status).toBe("UNREADABLE");
  });

  it("rebuilds spaced columns from PDF coordinates", () => {
    const lines = linesFromPositionedText([
      { str: "Container Deposits", x: 40, y: 400, width: 110, height: 10 },
      { str: "2,000.00", x: 220, y: 400, width: 50, height: 10 },
      { str: "2,570.40", x: 220, y: 360, width: 50, height: 10 },
    ]);
    expect(lines[0]).toMatch(/Container Deposits\s+2,000\.00/);
    expect(lines[1]).toMatch(/2,570\.40/);
  });

  it("extracts a columned Gulf Badr style PDF without concatenating amounts", async () => {
    const bytes = await pdfWithColumns([
      { text: "GULF BADAR TAX INVOICE", x: 40, y: 740 },
      { text: "Invoice No GB2026", x: 40, y: 720 },
      { text: "Container Deposits", x: 40, y: 680 },
      { text: "2,000.00", x: 320, y: 680 },
      { text: "Documentation", x: 40, y: 660 },
      { text: "570.40", x: 320, y: 660 },
      { text: "2,570.40", x: 320, y: 620 },
      { text: "USD", x: 280, y: 620 },
      { text: "Equivalent in KSH", x: 40, y: 600 },
      { text: "334,152.00", x: 320, y: 600 },
    ]);
    const extracted = await extractShippingInvoiceText({ bytes, mimeType: "application/pdf", fileName: "gulf.pdf" });
    expect(extracted.readable).toBe(true);
    const parsed = parseShippingInvoiceText(extracted.text, "USD");
    expect(parsed.total).toBe(2570.4);
    expect(parsed.deposit).toBe(2000);
  });
});
