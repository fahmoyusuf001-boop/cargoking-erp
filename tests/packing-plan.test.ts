import { describe, expect, it } from "vitest";
import { calculatePackingPlan, ratePackingLine } from "../src/lib/duty/packing-plan";
import { calcDuty } from "../src/lib/duty/engine";
import { fallbackPlan, parseAiPlan, detectAiProvider, AI_KEY_MISSING_NOTICE } from "../src/lib/duty/ai-plan";

const MIXED = [
  { desc: "PIPE THREADING MACHINE", hs: "84597000", qty: 1, gw: 2600, cbm: 4.2, fob: 8400 },
  { desc: "AIR COMPRESSOR EQUIPMENT", hs: "84148000", qty: 2, gw: 1800, cbm: 3.1, fob: 5200 },
  { desc: "OFFICE FURNITURE SET", hs: "94036000", qty: 12, gw: 2200, cbm: 18, fob: 3600 },
  { desc: "PLYWOOD BOARDS", hs: "44123300", qty: 80, gw: 6400, cbm: 22, fob: 4100 },
  { desc: "STEEL WORKBENCH", hs: "73269099", qty: 4, gw: 900, cbm: 2.4, fob: 1100 },
];
const PARAMS = { fx: 130, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 };

describe("packing list tax breakdown", () => {
  it("uses furniture and plywood rates and shows tax per CBM and per kg", () => {
    expect(ratePackingLine(MIXED[2])).toMatchObject({ duty: 0.45, excRate: 0.3 });
    expect(ratePackingLine(MIXED[3]).duty).toBe(0.35);
    expect(ratePackingLine(MIXED[0]).duty).toBe(0);
    const plan = calculatePackingPlan(PARAMS, MIXED);
    expect(plan.lines).toHaveLength(5);
    expect(plan.lines[2].excise).toBeGreaterThan(0);
    expect(plan.lines[2].total).toBeGreaterThan(plan.lines[0].total);
    expect(plan.lines[2].taxPerCbm).toBeGreaterThan(0);
    expect(plan.lines[0].taxPerKg).toBeGreaterThan(0);
    const engine = calcDuty(PARAMS, MIXED.map((line) => ({ ...line, duty: ratePackingLine(line).duty, spec: ratePackingLine(line).spec, excRate: ratePackingLine(line).excRate })));
    expect(plan.full.total).toBeCloseTo(engine.totals.total, 6);
    expect(plan.lines[2].importDuty).toBeCloseTo(engine.lines[2].duty, 6);
    expect(plan.full.idf + plan.full.rdl).toBeCloseTo(engine.totals.idf, 6);
  });

  it("recalculates selected totals from the duty engine after lines are left out", () => {
    const full = calculatePackingPlan(PARAMS, MIXED);
    const selected = calculatePackingPlan(PARAMS, MIXED, [true, true, false, false, true]);
    expect(selected.kept).toBe(3);
    expect(selected.leftOut).toBe(2);
    expect(selected.selected.total).toBeLessThan(full.full.total);
    expect(selected.savedKes).toBeCloseTo(full.full.total - selected.selected.total, 6);
    const kept = MIXED.filter((_, index) => [true, true, false, false, true][index]).map((line) => {
      const rated = ratePackingLine(line);
      return { ...line, duty: rated.duty, spec: rated.spec, excRate: rated.excRate };
    });
    expect(selected.selected.total).toBeCloseTo(calcDuty(PARAMS, kept).totals.total, 6);
  });
});

describe("instruction planner", () => {
  it("leaves out furniture and boards from English instructions", () => {
    const plan = calculatePackingPlan(PARAMS, MIXED);
    const result = fallbackPlan("Leave out high-tax items like furniture and boards, prioritize 0%-10% machines and equipment, keep total taxes under KES 1.5M", plan);
    expect(result.decisions[0].keep).toBe(true);
    expect(result.decisions[1].keep).toBe(true);
    expect(result.decisions[2].keep).toBe(false);
    expect(result.decisions[3].keep).toBe(false);
  });

  it("understands Swahili instructions", () => {
    const plan = calculatePackingPlan(PARAMS, MIXED);
    const result = fallbackPlan("Acha fanicha na mbao, weka mashine na vifaa, kodi isiwe zaidi ya KES 1.5M", plan);
    expect(result.decisions[2].keep).toBe(false);
    expect(result.decisions[0].keep).toBe(true);
    expect(fallbackPlan("Leave out furniture and chairs", calculatePackingPlan(PARAMS, [{ desc: "WOODEN OFFICE CHAIRS", hs: "94016900", gw: 960, cbm: 9.5, fob: 1800 }])).decisions[0].keep).toBe(false);
    expect(result.summary).toMatch(/Mpango|mistari/i);
  });

  it("rejects invalid AI output and keeps only valid line indices", () => {
    expect(parseAiPlan("not json", 5)).toBeNull();
    expect(parseAiPlan("{\"taxes\": 12}", 5)).toBeNull();
    const parsed = parseAiPlan("```json\n{\"include\":[0,1,99],\"decisions\":[{\"index\":2,\"keep\":false,\"reason\":\"furniture\"}],\"summary\":\"Keep machines\",\"totalTax\": 1}\n```", 5);
    expect(parsed?.decisions.filter((item) => item.keep).map((item) => item.index)).toEqual([0, 1]);
    expect(parsed?.summary).toBe("Keep machines");
  });

  it("detects no provider when keys are missing", () => {
    expect(detectAiProvider({})).toBeNull();
    expect(AI_KEY_MISSING_NOTICE).toMatch(/AI API key is not configured/);
    expect(detectAiProvider({ XAI_API_KEY: "x" })?.model).toBe("grok-4.3");
  });
});
