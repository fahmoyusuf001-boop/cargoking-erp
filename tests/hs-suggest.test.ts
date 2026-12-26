import { describe, expect, it } from "vitest";
import { buildHsIndex, hsAlarm, suggestHs } from "../src/lib/hs-suggest";

const steel = [
  { rowId: "1", description: "STEEL ROLL", hsCode: "72123000", importDutyPct: 35, recordDate: "2026-11-04", clientGroup: "KAISH" },
  { rowId: "2", description: "steel rolls", hsCode: "72123000", importDutyPct: 35, recordDate: "2026-12-01", clientGroup: "KAISH" },
  { rowId: "3", description: "Steel roll", hsCode: "72107000", importDutyPct: 35, recordDate: "2026-10-02", clientGroup: "ORIENT" },
  { rowId: "bad", description: "STEEL ROLL", hsCode: "94033000", importDutyPct: 25, recordDate: "2026-12-11", clientGroup: "KAISH" },
];

describe("HS suggestions", () => {
  it("flags a furniture code on a steel roll and leaves the usual code alone", () => {
    const index = buildHsIndex(steel);
    const top = suggestHs(index, "steel rolls", "bad")[0];
    expect(top.hs).toBe("72123000");
    const alarm = hsAlarm(index, { description: "STEEL ROLL", hs: "94033000", duty: 25, rowId: "bad" });
    expect(alarm?.text).toMatch(/possibly incorrect/);
    expect(alarm?.text).toMatch(/72123000/);
    expect(alarm?.text).toMatch(/based on 3 similar entries/);
    expect(hsAlarm(index, { description: "STEEL ROLL", hs: "72123000", duty: 35, rowId: "1" })).toBeNull();
  });

  it("flags a duty mismatch on the same 6 digits, and a chapter mismatch with no history", () => {
    const index = buildHsIndex([
      { rowId: "w1", description: "steel wool", hsCode: "73231000", correctedHs: "7323109000", correctedDutyPct: 35, importDutyPct: 25, recordDate: "2026-12-11", clientGroup: "KAISH" },
      { rowId: "w2", description: "STEEL WOOL", hsCode: "73231000", correctedHs: "7323109000", correctedDutyPct: 35, importDutyPct: 25, recordDate: "2026-12-10", clientGroup: "KAISH" },
      { rowId: "open", description: "steel wool", hsCode: "73231000", importDutyPct: 25, recordDate: "2026-12-09", clientGroup: "SUMMER" },
    ]);
    const alarm = hsAlarm(index, { description: "steel wool", hs: "73231000", duty: 25, rowId: "open" });
    expect(alarm?.text).toMatch(/7323109000 \(35%\)/);
    expect(hsAlarm(index, { description: "garlic", hs: "94033000", duty: 25 })).toMatchObject({ source: "chapter" });
    expect(hsAlarm(index, { description: "garlic", hs: "07032000", duty: 25 })).toBeNull();
  });

  it("leaves a one-off match and a split duty alone", () => {
    const index = buildHsIndex([
      { rowId: "a", description: "ground anchor", hsCode: "73269090", importDutyPct: 35, recordDate: "2026-01-01", clientGroup: "KAISH" },
      { rowId: "b", description: "ground anchor bolt", hsCode: "84229000", importDutyPct: 10, recordDate: "2026-02-01", clientGroup: "KAISH" },
      { rowId: "i1", description: "inverter", hsCode: "85072000", importDutyPct: 0, recordDate: "2026-01-01", clientGroup: "KAISH" },
      { rowId: "i2", description: "inverter", hsCode: "85072000", importDutyPct: 0, recordDate: "2026-02-01", clientGroup: "KAISH" },
      { rowId: "i3", description: "inverter", hsCode: "85072000", importDutyPct: 35, recordDate: "2026-03-01", clientGroup: "KAISH" },
      { rowId: "i4", description: "inverter", hsCode: "85072000", importDutyPct: 35, recordDate: "2026-04-01", clientGroup: "KAISH" },
    ]);
    expect(hsAlarm(index, { description: "ground anchor bolt", hs: "84229000", duty: 10, rowId: "b" })).toBeNull();
    expect(hsAlarm(index, { description: "inverter", hs: "85072000", duty: 0, rowId: "i1" })).toBeNull();
    expect(hsAlarm(index, { description: "inverter", hs: "85072000", duty: 35, rowId: "i3" })).toBeNull();
    expect(hsAlarm(buildHsIndex([]), { description: "sofa cover", hs: "63049300", duty: 25 })).toBeNull();
    expect(hsAlarm(buildHsIndex([]), { description: "sofa", hs: "63049300", duty: 25 })?.text).toMatch(/chapter 94/);
    const mixed = buildHsIndex([
      { rowId: "1", description: "STEEL ROLL", hsCode: "72123000", importDutyPct: 35, recordDate: "2026-01-01", clientGroup: "KAISH" },
      { rowId: "2", description: "STEEL ROLL", hsCode: "72123000", importDutyPct: 35, recordDate: "2026-02-01", clientGroup: "KAISH" },
      { rowId: "3", description: "STEEL ROLL", hsCode: "72123000", importDutyPct: 35, recordDate: "2026-03-01", clientGroup: "KAISH" },
      { rowId: "g", description: "Steel coil (galvanised) rolls", hsCode: "72104900", importDutyPct: 35, recordDate: "2026-04-01", clientGroup: "KAISH" },
      { rowId: "h1", description: "HOTROLLED STEEL COILS", hsCode: "72082700", importDutyPct: 0, recordDate: "2026-01-01", clientGroup: "SUMMER" },
      { rowId: "c1", description: "Steel coil", hsCode: "72106100", importDutyPct: 25, recordDate: "2026-01-01", clientGroup: "OTHER" },
    ]);
    expect(hsAlarm(mixed, { description: "Steel coil (galvanised) rolls", hs: "72104900", duty: 35, rowId: "g" })).toBeNull();
    expect(hsAlarm(mixed, { description: "HOTROLLED STEEL COILS", hs: "72082700", duty: 0, rowId: "h1" })).toBeNull();
    const empty = buildHsIndex([]);
    expect(hsAlarm(empty, { description: "ELECTRIC STEAM IRON", hs: "85098000", duty: 25 })).toBeNull();
    expect(hsAlarm(empty, { description: "Rebar cutting machine", hs: "84622900", duty: 0 })).toBeNull();
    expect(hsAlarm(empty, { description: "Galvanised angle iron / round steel pipe", hs: "73063000", duty: 10 })).toBeNull();
    expect(hsAlarm(empty, { description: "STEEL ROLL", hs: "94033000", duty: 25 })?.text).toMatch(/72123000/);
    expect(hsAlarm(empty, { description: "iron rod", hs: "94033000", duty: 25 })?.text).toMatch(/chapter 72\/73/);
    expect(hsAlarm(empty, { description: "Hardware and hand tools with steel wool", hs: "82055900", duty: 10 })).toBeNull();
  });

  it("does not flag a short description that has no chapter rule and no similar entries", () => {
    const index = buildHsIndex([{ rowId: "only", description: "widget", hsCode: "99999999", importDutyPct: 10, recordDate: "2026-01-01", clientGroup: "KAISH" }]);
    expect(hsAlarm(index, { description: "widget", hs: "99999999", duty: 10, rowId: "only" })).toBeNull();
  });

  it("lists headings when similar steel rolls do not share one code", () => {
    const index = buildHsIndex([
      { rowId: "a", description: "steel roll", hsCode: "72081000", importDutyPct: 10, recordDate: "2024-01-01", clientGroup: "KAISH" },
      { rowId: "b", description: "steel roll", hsCode: "72107000", importDutyPct: 10, recordDate: "2024-02-01", clientGroup: "KAISH" },
      { rowId: "c", description: "steel roll", hsCode: "72091500", importDutyPct: 10, recordDate: "2024-03-01", clientGroup: "KAISH" },
      { rowId: "d", description: "steel roll", hsCode: "94033000", importDutyPct: 25, recordDate: "2026-01-01", clientGroup: "KAISH" },
    ]);
    const alarm = hsAlarm(index, { description: "steel roll", hs: "94033000", duty: 25, rowId: "d" });
    expect(alarm?.text).toMatch(/7208/);
    expect(alarm?.text).toMatch(/7210/);
    expect(alarm?.text).toMatch(/based on 3 similar entries/);
  });

  it("does not alarm a row that already carries a correction", () => {
    const index = buildHsIndex(steel);
    expect(hsAlarm(index, { description: "STEEL ROLL", hs: "94033000", duty: 25, corrected: true })).toBeNull();
  });
});
