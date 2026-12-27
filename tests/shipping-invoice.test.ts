import { describe, expect, it } from "vitest";
import { demoShippingInvoicePdf } from "../src/lib/demo-shipping-invoice";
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

  it("does not compare USD and KSH as if they were the same number", () => {
    const parsed = parseShippingInvoiceText(withDeposit, "USD");
    const sameNumber = compareShippingInvoice({ parsed, typedAmount: 80, typedCurrency: "KSH", fxRate: 135 });
    expect(sameNumber.status).toBe("MISMATCH");
    expect(sameNumber.conversionNote).toMatch(/1 USD = 135 KSH/);
    expect(sameNumber.expected).toBe(10800);
    const converted = compareShippingInvoice({ parsed, typedAmount: 10800, typedCurrency: "KSH", fxRate: 135 });
    expect(converted.status).toBe("MATCH");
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
