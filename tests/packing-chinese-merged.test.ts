import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deterministicRegroup, gridsFromWorkbook, regroupPackingList } from "../src/lib/duty/packing-regroup";
import { moneyAmount } from "../src/lib/duty/packing-zh";

const FIXTURE = path.join(__dirname, "fixtures", "cclu7886989-packing.xlsx");

describe("Chinese merged-cell packing list CCLU7886989", () => {
  it("parses 材料名称 headers, ignores technical notes in 单价/金额, and keeps merged carton totals", async () => {
    expect(moneyAmount("额度流量30m³/h,DN50（2寸）管口，匹配公共池循环量；装填石英砂470KG")).toBeNull();
    expect(moneyAmount("220V,流量25-30m³/h，口径DN50,保护砂杠不被毛发堵塞")).toBeNull();
    expect(moneyAmount("1,250.50")).toBe(1250.5);

    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    expect(sheets[0]?.name).toBe("Sheet1");
    const result = deterministicRegroup(sheets, "CCLU7886989.xlsx");
    expect(result.totals.ctns).toBe(932);
    expect(result.totals.kg).toBeCloseTo(26712.87, 2);
    expect(result.totals.cbm).toBeCloseTo(71.14, 2);
    expect(result.totals.cbm).toBe(71.14);
    expect(result.lines.length).toBeLessThanOrEqual(20);
    expect(result.canProceed).toBe(true);
    expect(result.highlights.biggestWeight?.desc).toMatch(/Ceramic tiles/i);
    expect(result.highlights.biggestWeight?.kg).toBeCloseTo(15312.5, 1);
    expect(result.highlights.biggestCbm?.desc).toMatch(/Steel security doors/i);
    expect(result.highlights.biggestCbm?.cbm).toBeCloseTo(32.38, 2);
    expect(result.lines.every((line) => /[A-Za-z]/.test(line.desc))).toBe(true);
    const blob = result.lines.map((line) => `${line.desc} ${line.descCn} ${line.members.join(" ")}`).join(" ");
    expect(blob).toMatch(/毛巾架|Towel racks/i);
    expect(blob).toMatch(/海绵贴|Sponge pads/i);
    expect(result.printedTotals?.ctns).toBe(932);
    expect(result.printedTotals?.kg).toBeCloseTo(26712.87, 2);
  });

  it("falls back to the built-in regrouper when live AI stalls past the timeout", async () => {
    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    const started = Date.now();
    const hanging = (() => new Promise(() => undefined)) as typeof fetch;
    const result = await regroupPackingList({
      sheets,
      file: "CCLU7886989.xlsx",
      env: { XAI_API_KEY: "test-xai-key", PACKING_AI_TIMEOUT_MS: "40", PACKING_AI_BUDGET_MS: "80" },
      fetchImpl: hanging,
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result.source).toBe("fallback");
    expect(result.notice).toMatch(/timed out/i);
    expect(result.totals.ctns).toBe(932);
    expect(result.highlights.biggestWeight?.desc).toMatch(/Ceramic tiles/i);
    expect(result.lines.length).toBeLessThanOrEqual(20);
  });
});
