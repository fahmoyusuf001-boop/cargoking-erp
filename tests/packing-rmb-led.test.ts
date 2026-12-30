import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deterministicRegroup, discussRegroup, gridsFromWorkbook } from "../src/lib/duty/packing-regroup";

const FIXTURE = path.join(__dirname, "fixtures", "rmb-led-invoice-packing.xlsx");

describe("AYG RMB LED invoice / packing list", () => {
  it("detects RMB, reads NW/GW carton weights, ignores 合计, and totals CBM from formulas", async () => {
    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    const result = deterministicRegroup(sheets, "rmb-led-invoice-packing.xlsx");
    expect(result.currency.code).toBe("CNY");
    expect(result.currency.needsConfirm).toBe(true);
    expect(result.currency.originalAmount).toBeCloseTo(165702, 2);
    expect(result.totals.fob).toBeCloseTo(165702, 2);
    expect(result.totals.kg).toBeCloseTo(10185.5, 1);
    expect(result.nwKg).toBeCloseTo(9495.8, 1);
    expect(result.totals.cbm).toBeCloseTo(59.73, 1);
    expect(result.totals.ctns).toBe(1341);
    expect(result.lines.length).toBeGreaterThanOrEqual(1);
    expect(result.lines.length).toBeLessThanOrEqual(4);
    expect(result.lines.some((line) => /合计/.test(line.desc))).toBe(false);
    expect(result.shouldPreview).toBe(true);
    expect(result.notes.join(" ")).toMatch(/RMB|CNY/);
    expect(result.notes.join(" ")).not.toMatch(/FOB USD 165,?702/);
  });

  it("tells Discuss First that the invoice is in RMB and not USD", async () => {
    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    const base = deterministicRegroup(sheets, "rmb-led-invoice-packing.xlsx");
    const chat = await discussRegroup({
      message: "what currency is this invoice?",
      lines: base.lines,
      originalLines: base.originalLines,
      currency: base.currency,
      env: {},
    });
    expect(chat.currency.code).toBe("CNY");
    expect(chat.totals.fob).toBeCloseTo(165702, 2);
  });
});
