import { describe, expect, it } from "vitest";
import {
  spareCountRecordLabel,
  spareIssueRecordLabel,
  spareOrderRecordLabel,
  sparePaymentRecordLabel,
  spareReceiptRecordLabel,
  spareRecordMatches,
} from "../src/lib/spares-records";

const when = new Date("2027-01-02T06:58:00.000Z");

describe("spares records labels", () => {
  it("shows every purchase order line and hides cost when the user cannot see cost", () => {
    const lines = [
      { code: "ENG-P-0001", name: "Fan belt – 2630", qty: 5, unitCostKes: 1800 },
      { code: "FLT-0012", name: "Oil filter – Mercedes Actros", qty: 2, unitCostKes: 850 },
    ];
    expect(spareOrderRecordLabel({ supplier: "ADNAN", status: "ORDERED", lines, createdAt: when, seeCost: true }))
      .toBe("ADNAN · ORDERED · ENG-P-0001 Fan belt – 2630 × 5 @ 1,800; FLT-0012 Oil filter – Mercedes Actros × 2 @ 850 · 02 Jan 09:58");
    expect(spareOrderRecordLabel({ supplier: "ADNAN", status: "ORDERED", lines, createdAt: when, seeCost: false }))
      .toBe("ADNAN · ORDERED · ENG-P-0001 Fan belt – 2630 × 5; FLT-0012 Oil filter – Mercedes Actros × 2 · 02 Jan 09:58");
  });

  it("labels receipts, issues, payments, and stock counts with items and date", () => {
    expect(spareReceiptRecordLabel({
      invoiceNumber: "INV-19",
      supplier: "ADNAN",
      lines: [{ code: "ENG-P-0001", name: "Fan belt – 2630", qty: 5 }],
      receivedAt: when,
    })).toBe("INV-19 · ADNAN · ENG-P-0001 Fan belt – 2630 × 5 · 02 Jan 09:58");
    expect(spareIssueRecordLabel({
      kind: "SALE",
      plate: "KAA 123A",
      customer: "Walk-in",
      lines: [{ code: "FLT-0012", name: "Oil filter – Mercedes Actros", qty: 1 }],
      createdAt: when,
    })).toBe("SALE KAA 123A Walk-in · FLT-0012 Oil filter – Mercedes Actros × 1 · 02 Jan 09:58");
    expect(sparePaymentRecordLabel({ amountKes: 2500, party: "ADNAN", recordedAt: when })).toBe("KES 2,500 · ADNAN · 02 Jan 09:58");
    expect(spareCountRecordLabel({ status: "PENDING", createdAt: when })).toBe("Count PENDING · 02 Jan 09:58");
  });

  it("filters record labels by the search text", () => {
    const label = "ADNAN · ORDERED · ENG-P-0001 Fan belt – 2630 × 5 @ 1,800 · 02 Jan 09:58";
    expect(spareRecordMatches(label, "fan belt")).toBe(true);
    expect(spareRecordMatches(label, "ADNAN")).toBe(true);
    expect(spareRecordMatches(label, "brake pad")).toBe(false);
    expect(spareRecordMatches(label, "  ")).toBe(true);
  });
});
