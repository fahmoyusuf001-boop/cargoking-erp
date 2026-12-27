import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareShippingInvoice, parseShippingInvoiceText } from "../src/lib/shipping-invoice";
import { extractShippingInvoiceText } from "../src/server/shipping-invoice-extract";

const fixtureDir = path.join(__dirname, "fixtures/shipping-invoices-remaining");
const manifest = JSON.parse(readFileSync(path.join(fixtureDir, "manifest.json"), "utf8")) as {
  samples: {
    file: string;
    expected_invoice_total: number;
    included_deposit: number;
    expected_amount: number;
    currency: "USD" | "KSH";
    payment_currency: "USD" | "KSH";
  }[];
};

describe("remaining shipping invoice samples", () => {
  for (const sample of manifest.samples) {
    it(`reads ${sample.file} through extraction and comparison`, async () => {
      const bytes = readFileSync(path.join(fixtureDir, sample.file));
      const extracted = await extractShippingInvoiceText({
        bytes,
        mimeType: "application/pdf",
        fileName: sample.file,
      });
      expect(extracted.readable).toBe(true);
      const parsed = parseShippingInvoiceText(extracted.text, sample.currency);
      const check = compareShippingInvoice({
        parsed,
        typedAmount: sample.expected_amount,
        typedCurrency: sample.payment_currency,
        fxRate: 135,
      });
      expect(parsed.total).toBe(sample.expected_invoice_total);
      expect(parsed.depositStatus === "FOUND" ? parsed.deposit : 0).toBe(sample.included_deposit);
      expect(check.expected).toBe(sample.expected_amount);
      expect(check.status).toBe("MATCH");
    }, 60000);
  }
});
