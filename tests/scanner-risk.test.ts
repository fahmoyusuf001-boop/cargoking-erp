import { describe, expect, it } from "vitest";
import { buildComparison, summariseComparisons } from "../src/lib/acd-compare";
import { compareOriginalToAcd } from "../src/lib/scanner-risk";

describe("cross check originals and scanner risk", () => {
  it("records weight, item-name, and scanner warnings without treating them as a stop", () => {
    const result = compareOriginalToAcd(
      [
        { desc: "BOTTLE RINSING MACHINE", hs: "84222000", gw: 1200 },
        { desc: "ELECTRIC MOTOR", hs: "85015200", gw: 800 },
      ],
      [{ desc: "RINSING UNIT", hs: "84222000", gw: 900 }],
    );
    const text = [...result.notes, ...result.scanner].join(" ");
    expect(text).toMatch(/lower than the Original PL weight/);
    expect(text).toMatch(/Item name on the ACD/);
    expect(result.scanner.join(" ")).toMatch(/ELECTRIC MOTOR/);
    expect(result.scanner.join(" ")).toMatch(/not on the ACD sheet/);
  });

  it("leaves original duty blank when there is no invoice, and keeps no-invoice duty out of the KPI total", () => {
    const estimated = buildComparison({
      consignee: "APO STEEL",
      reference: "APO EST 1X20FT",
      missingDocsReason: "Original Invoice: Not provided",
      missingDocsBy: "Screen Admin",
      lines: [{ description: "RAIL STEEL", hsCode: "73021000", grossKg: 20000, duty: 0, originalFobUsd: null, acdFobUsd: 9600 }],
    });
    expect(estimated?.estimated).toBe(true);
    expect(estimated?.lines[0].originalDutyKes).toBeNull();
    expect(estimated?.missingDocsReason).toMatch(/Not provided/);

    const invoiced = buildComparison({
      consignee: "APO STEEL",
      reference: "APO 10X20FT",
      params: { fx: 130, freight: 0, vat: 0.16 },
      lines: [{ description: "RAIL STEEL", hsCode: "73021000", grossKg: 20000, duty: 0, originalFobUsd: 18000, acdFobUsd: 11000, originalDutyKes: 5000, acdDutyKes: 3000 }],
    });
    const summary = summariseComparisons([estimated!, invoiced!]);
    expect(summary.originalDutyKes).toBe(invoiced?.originalDutyKes);
    expect(summary.acdDutyKes).toBe(invoiced?.acdDutyKes);
    expect(summary.dutyDiffKes).toBe((invoiced?.originalDutyKes || 0) - (invoiced?.acdDutyKes || 0));
  });
});
