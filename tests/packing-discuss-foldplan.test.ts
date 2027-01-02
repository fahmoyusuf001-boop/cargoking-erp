import { describe, expect, it } from "vitest";
import { discussRegroup, fallbackDiscuss, totalsOf, type RegroupLine } from "../src/lib/duty/packing-regroup";
import { applyCompactFoldPlan, parseFoldPlan, parseTargetLineCount } from "../src/lib/duty/packing-fold";

const AYG_PROMPT = "seen the 20 items list. now i need only 8 items. so to select the most deserving items lets use this criteria. the most CBM and Most WEIGHT items will be selected, followed by scanner sensitive items. now give me.";

function line(partial: Partial<RegroupLine> & { desc: string; ctns: number; cbm: number; kg: number }): RegroupLine {
  return {
    id: partial.id || partial.desc,
    desc: partial.desc,
    descCn: partial.descCn || "",
    hs: partial.hs || "",
    hsHint: "",
    ctns: partial.ctns,
    qty: partial.qty ?? partial.ctns,
    cbm: partial.cbm,
    kg: partial.kg,
    fob: partial.fob ?? 0,
    members: partial.members || [partial.desc],
    unnamedCartons: 0,
    sourceRows: partial.sourceRows || [1],
    scannerSensitive: partial.scannerSensitive,
  };
}

function twentyLines(): RegroupLine[] {
  const rows: Array<[string, string, number, number, number, boolean?]> = [
    ["Filling machine", "84131100", 80, 12.4, 7200, true],
    ["Rebar cutter and bender", "84622900", 40, 6.2, 3100, true],
    ["Woodworking carving machine", "84659200", 36, 5.8, 1800, true],
    ["Air compressor", "84148000", 24, 4.1, 1600, true],
    ["Steel coils", "72083900", 50, 5.5, 4200, true],
    ["Ceramic tiles", "69072100", 90, 6.4, 2100],
    ["BOPP film rolls", "39202010", 70, 4.8, 1400],
    ["Office chairs", "94013000", 60, 3.9, 720],
    ["PVC resin bags", "39041000", 55, 3.2, 1100],
    ["Paper rolls", "48041100", 48, 3.6, 980],
    ["LED lamps", "94054000", 42, 2.1, 310],
    ["Kitchen cabinets", "94034000", 38, 3.4, 640],
    ["Hand tools", "82055900", 44, 1.8, 390],
    ["Plastic household goods", "39249000", 52, 2.2, 280],
    ["Cotton garments", "61091000", 46, 1.7, 210],
    ["Spare machine parts", "84799000", 40, 1.2, 350],
    ["Courier parcels", "98000000", 3, 0.1, 20.87],
    ["Gift samples", "98000000", 8, 0.445, 42],
    ["Packing tape and wrap", "39191000", 56, 0.9, 70],
    ["Unnamed carton", "", 50, 1.4, 200],
  ];
  return rows.map((row, index) => line({
    id: `g${index + 1}`,
    desc: row[0],
    hs: row[1],
    ctns: row[2],
    cbm: row[3],
    kg: row[4],
    scannerSensitive: Boolean(row[5]),
    sourceRows: [index + 2],
  }));
}

function expectExactTotals(lines: RegroupLine[]) {
  const totals = totalsOf(lines);
  expect(totals.ctns).toBe(932);
  expect(totals.cbm).toBe(71.145);
  expect(totals.kg).toBe(26712.87);
}

describe("Discuss First compact foldPlan and AYG 8-item trim", () => {
  it("parses AYG's exact 8-item prompt without treating the 20-item list as the target", () => {
    expect(parseTargetLineCount(AYG_PROMPT)).toBe(8);
    expect(parseTargetLineCount("only 8 items")).toBe(8);
    expect(parseTargetLineCount("reduce to 8")).toBe(8);
    expect(parseTargetLineCount("trim to 8")).toBe(8);
    expect(parseTargetLineCount("keep 8")).toBe(8);
    expect(parseTargetLineCount("select 8")).toBe(8);
    expect(parseTargetLineCount("give me 8 items")).toBe(8);
    expect(parseTargetLineCount("top 8")).toBe(8);
  });

  it("turns a compact foldPlan into exact 8 lines, a 12-item remove table, and Remove and Update table", async () => {
    const lines = twentyLines();
    expectExactTotals(lines);
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        reply: "Keep the high-CBM machines, steel coils and tiles. Fold the smaller cartons into those kept lines.",
        changed: false,
        foldPlan: {
          keep: [1, 2, 3, 4, 5, 6, 7, 8],
          folds: [
            { remove: 9, into: 7 },
            { remove: 10, into: 8 },
            { remove: 11, into: 6 },
            { remove: 12, into: 8 },
            { remove: 13, into: 2 },
            { remove: 14, into: 7 },
            { remove: 15, into: 8 },
            { remove: 16, into: 1 },
            { remove: 17, into: 8 },
            { remove: 18, into: 8 },
            { remove: 19, into: 7 },
          ],
        },
      }) } }],
    }), { status: 200 })) as typeof fetch;

    const preview = await discussRegroup({
      message: AYG_PROMPT,
      lines,
      originalLines: lines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(preview.source).toBe("ai");
    expect(preview.changed).toBe(false);
    expect(preview.lines).toHaveLength(20);
    expect(preview.pendingPlan?.proposedLines).toHaveLength(8);
    expect(preview.pendingPlan?.items).toHaveLength(12);
    expect(preview.itemsToRemove).toHaveLength(12);
    expect(preview.itemsToRemove[0]).toEqual(expect.objectContaining({
      lineNumber: expect.any(Number),
      description: expect.any(String),
      ctns: expect.any(Number),
      cbm: expect.any(Number),
      weightKg: expect.any(Number),
      foldIntoDescription: expect.any(String),
    }));
    expect(preview.pendingAction).toEqual({ type: "remove-and-update", label: "Remove and Update table" });
    expectExactTotals(preview.pendingPlan!.proposedLines);
    expect(preview.reply).toMatch(/high-CBM machines|steel coils|tiles/i);
    expect(preview.reply).not.toMatch(/I can merge, split, rename or set HS codes/);

    const unnamed = preview.itemsToRemove.find((item) => item.lineNumber === 20);
    expect(unnamed?.description).toMatch(/Unnamed carton/);
    expect(unnamed?.foldIntoDescription).toBeTruthy();

    const applied = await discussRegroup({
      message: "Remove and Update table",
      lines: preview.lines,
      originalLines: lines,
      pendingPlan: preview.pendingPlan,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(applied.changed).toBe(true);
    expect(applied.lines).toHaveLength(8);
    expectExactTotals(applied.lines);
    expect(applied.pendingAction).toBeNull();
  });

  it("auto-folds omitted removed lines and still preserves exact container totals", () => {
    const lines = twentyLines();
    const plan = applyCompactFoldPlan(lines, parseFoldPlan({ keep: [1, 2, 3, 4, 5, 6, 7, 8], folds: [{ remove: 17, into: 8 }] })!);
    expect(plan.proposedLines).toHaveLength(8);
    expect(plan.itemsToRemove).toHaveLength(12);
    expectExactTotals(plan.proposedLines);
    expect(plan.itemsToRemove.find((item) => item.lineNumber === 17)?.foldIntoDescription).toBe("Office chairs");
  });

  it("answers AYG's exact prompt from the built-in fallback with the 8-item preview, never the generic help line", async () => {
    const lines = twentyLines();
    const fallback = fallbackDiscuss(AYG_PROMPT, {
      lines,
      totals: totalsOf(lines),
      highlights: { biggestCbm: { index: 0, desc: lines[0].desc, cbm: lines[0].cbm }, biggestWeight: { index: 0, desc: lines[0].desc, kg: lines[0].kg } },
      originalLines: lines,
    });
    expect(fallback.changed).toBe(false);
    expect(fallback.pendingPlan?.proposedLines).toHaveLength(8);
    expect(fallback.pendingPlan?.itemsToRemove).toHaveLength(12);
    expect(fallback.reply).not.toMatch(/I can merge, split, rename or set HS codes/);
    expect(fallback.reply).toMatch(/CBM|kg|scanner/i);
    expectExactTotals(fallback.pendingPlan!.proposedLines);

    const preview = await discussRegroup({
      message: AYG_PROMPT,
      lines,
      originalLines: lines,
      env: {},
    });
    expect(preview.changed).toBe(false);
    expect(preview.lines).toHaveLength(20);
    expect(preview.pendingPlan?.keepCount).toBe(8);
    expect(preview.itemsToRemove).toHaveLength(12);
    expect(preview.pendingAction?.label).toBe("Remove and Update table");
    expect(preview.reply).not.toMatch(/I can merge, split, rename or set HS codes/);

    const typed = await discussRegroup({
      message: "Remove and Update table",
      lines: preview.lines,
      originalLines: lines,
      pendingPlan: preview.pendingPlan,
      env: {},
    });
    expect(typed.changed).toBe(true);
    expect(typed.lines).toHaveLength(8);
    expectExactTotals(typed.lines);
  });
});
