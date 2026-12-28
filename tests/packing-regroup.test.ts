import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  deterministicRegroup,
  discussRegroup,
  fallbackDiscuss,
  gridsFromWorkbook,
  highlightsOf,
  regroupPackingList,
  totalsOf,
  type SheetGrid,
} from "../src/lib/duty/packing-regroup";

const FIXTURE = path.join(__dirname, "fixtures", "ayg-loose-messy.xlsx");

async function aygSheets() {
  return gridsFromWorkbook(readFileSync(FIXTURE));
}

const CLEAN: SheetGrid = {
  name: "Packing",
  rows: [
    ["Description", "HS code", "Qty", "CTNS", "Gross weight", "CBM", "FOB USD"],
    ["PIPE THREADING MACHINE", "84597000", 1, 1, 2600, 4.2, 8400],
    ["AIR COMPRESSOR", "84148000", 2, 2, 1800, 3.1, 5200],
  ],
};

describe("packing list regrouping", () => {
  it("parses the stacked AYG loose-cargo sheet into four groups with exact totals", async () => {
    const result = deterministicRegroup(await aygSheets(), "ayg-loose-messy.xlsx");
    expect(result.messy).toBe(true);
    expect(result.shouldPreview).toBe(true);
    expect(result.lines).toHaveLength(4);
    expect(result.lines[0].desc).toMatch(/Rebar cutter/i);
    expect(result.lines[0].desc).toMatch(/unnamed carton/i);
    expect(result.lines[0].ctns).toBe(4);
    expect(result.lines[0].cbm).toBeCloseTo(2.978, 3);
    expect(result.lines[0].kg).toBe(1050);
    expect(result.lines[1].desc).toMatch(/Woodworking carving machine/i);
    expect(result.lines[1].cbm).toBeCloseTo(11.887, 3);
    expect(result.lines[1].kg).toBe(1000);
    expect(result.lines[2].desc).toMatch(/Filling machine/i);
    expect(result.lines[2].descCn).toMatch(/加油机/);
    expect(result.lines[2].ctns).toBe(35);
    expect(result.lines[2].cbm).toBeCloseTo(35.36, 2);
    expect(result.lines[2].kg).toBe(8617);
    expect(result.lines[3].desc).toMatch(/Cutting wheels/i);
    expect(result.lines[3].ctns).toBe(400);
    expect(result.lines[3].cbm).toBeCloseTo(8.112, 3);
    expect(result.lines[3].kg).toBe(8000);
    expect(result.totals.ctns).toBe(440);
    expect(result.totals.cbm).toBeCloseTo(58.337, 3);
    expect(result.totals.kg).toBe(18667);
    expect(result.totals.fob).toBe(0);
    expect(result.printedTotals?.ctns).toBe(440);
    expect(result.printedTotals?.kg).toBe(18667);
  });

  it("does not double-count subtotals or drop the unnamed carton", async () => {
    const result = deterministicRegroup(await aygSheets());
    const sourceRows = result.lines.flatMap((line) => line.sourceRows);
    expect(sourceRows).toEqual(expect.arrayContaining([3, 4, 5, 6, 11, 16, 21]));
    expect(sourceRows).not.toEqual(expect.arrayContaining([7, 12, 17, 22, 26]));
    expect(result.lines[0].unnamedCartons).toBe(1);
    expect(result.lines.reduce((sum, line) => sum + line.ctns, 0)).toBe(440);
  });

  it("highlights the biggest CBM and biggest weight drivers", async () => {
    const result = deterministicRegroup(await aygSheets());
    expect(result.highlights.biggestCbm).toMatchObject({ index: 2, desc: "Filling machine" });
    expect(result.highlights.biggestCbm?.cbm).toBeCloseTo(35.36, 2);
    expect(result.highlights.biggestWeight).toMatchObject({ index: 2, desc: "Filling machine", kg: 8617 });
    const swapped = highlightsOf([
      { ...result.lines[0], cbm: 40, kg: 100 },
      { ...result.lines[1], cbm: 2, kg: 9000 },
    ]);
    expect(swapped.biggestCbm?.index).toBe(0);
    expect(swapped.biggestWeight?.index).toBe(1);
  });

  it("strips repeated headers, #REF! noise and blank FOB without blocking import", async () => {
    const sheets = await aygSheets();
    const inspected = deterministicRegroup(sheets);
    expect(inspected.reasons.join(" ")).toMatch(/repeats the column titles 4 times/);
    expect(inspected.reasons.join(" ")).toMatch(/#REF!/);
    expect(inspected.reasons.join(" ")).toMatch(/no FOB/);
    expect(inspected.notes.join(" ")).toMatch(/Subtotal rows/);
    expect(inspected.lines.every((line) => line.fob === 0)).toBe(true);
  });

  it("leaves a clean FOB packing list unflagged for auto-preview", () => {
    const result = deterministicRegroup([CLEAN], "clean.xlsx");
    expect(result.messy).toBe(false);
    expect(result.shouldPreview).toBe(false);
    expect(result.lines).toHaveLength(2);
    expect(result.totals.fob).toBe(13600);
    expect(result.totals.kg).toBe(4400);
  });

  it("uses the no-key fallback and keeps sheet quantities", async () => {
    const result = await regroupPackingList({ sheets: await aygSheets(), file: "ayg.xlsx", env: {} });
    expect(result.source).toBe("no-key");
    expect(result.notice).toMatch(/AI API key is not configured/);
    expect(result.totals.ctns).toBe(440);
    expect(result.totals.kg).toBe(18667);
  });

  it("rejects an AI regroup that changes shipment totals", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ lines: [{ desc: "Everything", ctns: 1, cbm: 1, kg: 1, fob: 0 }], summary: "wrong" }) } }],
    }), { status: 200 })) as typeof fetch;
    const result = await regroupPackingList({
      sheets: await aygSheets(),
      env: { OPENAI_API_KEY: "test-key" },
      fetchImpl,
    });
    expect(result.source).toBe("fallback");
    expect(result.totals.ctns).toBe(440);
    expect(result.lines).toHaveLength(4);
  });
});

describe("discuss first before ACD", () => {
  it("explains the CBM total without changing the list", async () => {
    const base = deterministicRegroup(await aygSheets());
    const chat = fallbackDiscuss("why is CBM 58.34?", base);
    expect(chat.changed).toBe(false);
    expect(chat.reply).toMatch(/58\.337 CBM/);
    expect(chat.reply).toMatch(/Filling machine/);
    expect(totalsOf(chat.lines).ctns).toBe(440);
  });

  it("refines Filling machine into fuel dispensers and keeps totals", async () => {
    const base = deterministicRegroup(await aygSheets());
    const first = await discussRegroup({ message: "why is CBM 58.34?", lines: base.lines, sheets: base.sheets, env: {} });
    expect(first.changed).toBe(false);
    const second = await discussRegroup({
      message: "split Filling machine into fuel dispensers HS 8413.11",
      lines: first.lines,
      sheets: first.sheets,
      history: [{ role: "user", text: "why is CBM 58.34?" }, { role: "assistant", text: first.reply }],
      env: {},
    });
    expect(second.changed).toBe(true);
    expect(second.lines[2].desc).toMatch(/Fuel dispensers/i);
    expect(second.lines[2].hs).toMatch(/^841311/);
    expect(second.totals.ctns).toBe(440);
    expect(second.totals.cbm).toBeCloseTo(58.337, 3);
    expect(second.totals.kg).toBe(18667);
    expect(second.highlights.biggestCbm?.desc).toMatch(/Fuel dispensers/i);
  });

  it("can combine steel machinery and still preserve overall CTNS CBM and kg", async () => {
    const base = deterministicRegroup(await aygSheets());
    const chat = fallbackDiscuss("combine all steel machinery into one line", base);
    expect(chat.changed).toBe(true);
    expect(chat.lines.length).toBeLessThan(base.lines.length);
    expect(totalsOf(chat.lines).ctns).toBe(440);
    expect(totalsOf(chat.lines).kg).toBe(18667);
  });
});
