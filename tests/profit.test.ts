import { describe, expect, it } from "vitest";
import { inProfitPeriod, profitLine, profitOutcome, profitPeriod, profitTotals, type ProfitBill } from "../src/lib/profit";

function bill(partial: Partial<ProfitBill> & Pick<ProfitBill, "client" | "costKsh" | "chargedKsh">): ProfitBill {
  const outcome = profitOutcome(partial.costKsh, partial.chargedKsh);
  return {
    id: partial.id || "1",
    blNumber: partial.blNumber || "BL1",
    client: partial.client,
    consignee: partial.consignee || "Consignee",
    containers: partial.containers || "40 ABCD1234567",
    date: partial.date ?? "2026-12-02",
    lines: partial.lines || [],
    costKsh: partial.costKsh,
    chargedKsh: partial.chargedKsh,
    chargedSource: partial.chargedSource || (partial.chargedKsh == null ? "none" : "entered"),
    invoiceRef: partial.invoiceRef || "",
    hasInvoiceFile: false,
    profitKsh: outcome.profitKsh,
    margin: outcome.margin,
    notBilled: outcome.notBilled,
  };
}

describe("profit and loss", () => {
  it("uses the Nairobi month unless a custom range is set", () => {
    expect(profitPeriod({ today: "2026-12-11" })).toEqual({ from: "2026-12-01", to: "2026-12-31", label: "2026-12" });
    expect(profitPeriod({ month: "2027-01", today: "2026-12-11" }).label).toBe("2027-01");
    expect(profitPeriod({ from: "2026-12-01", to: "2026-12-11", today: "2026-12-11" })).toEqual({ from: "2026-12-01", to: "2026-12-11", label: "2026-12-01 to 2026-12-11" });
    expect(inProfitPeriod("2026-12-11", "2026-12-01", "2026-12-31")).toBe(true);
    expect(inProfitPeriod("2026-11-30", "2026-12-01", "2026-12-31")).toBe(false);
  });

  it("converts USD with the stored rate and treats a blank charge as not billed", () => {
    const line = profitLine("SHIPPING CHARGES", "USD", 342, 135);
    expect(line?.ksh).toBe(46170);
    expect(profitLine("PORT/CFS CHARGES", "KSH", 0, 135)).toBeNull();
    expect(profitOutcome(46170, null)).toEqual({ profitKsh: null, margin: null, notBilled: true });
    expect(profitOutcome(46170, 50000)).toEqual({ profitKsh: 3830, margin: 7.7, notBilled: false });
    expect(profitOutcome(46170, 40000).profitKsh).toBe(-6170);
    expect(profitOutcome(1000, 0)).toMatchObject({ profitKsh: -1000, notBilled: false });
  });

  it("totals charged files and leaves unbilled files out of the net", () => {
    const totals = profitTotals([
      bill({ client: "SMART", costKsh: 1000, chargedKsh: 1500 }),
      bill({ client: "SMART", costKsh: 400, chargedKsh: null }),
      bill({ client: "KAISH", costKsh: 200, chargedKsh: 100 }),
    ]);
    expect(totals.find((row) => row.client === "SMART")).toMatchObject({ files: 2, costKsh: 1400, chargedKsh: 1500, profitKsh: 500, unbilled: 1 });
    expect(totals.find((row) => row.client === "KAISH")).toMatchObject({ profitKsh: -100, unbilled: 0 });
  });
});
