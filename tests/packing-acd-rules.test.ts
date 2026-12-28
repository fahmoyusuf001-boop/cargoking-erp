import { describe, expect, it } from "vitest";
import { canProceedAcd, consolidateForAcd, marketNoteFor } from "../src/lib/duty/packing-acd-rules";
import { deterministicRegroup, discussRegroup, type RegroupLine, type SheetGrid } from "../src/lib/duty/packing-regroup";

function line(partial: Partial<RegroupLine> & { desc: string }): RegroupLine {
  return {
    id: partial.id || partial.desc,
    desc: partial.desc,
    descCn: partial.descCn || "",
    hs: partial.hs || "",
    hsHint: "",
    ctns: partial.ctns ?? 1,
    qty: partial.qty ?? 1,
    cbm: partial.cbm ?? 1,
    kg: partial.kg ?? 10,
    fob: partial.fob ?? 0,
    members: partial.members || [partial.desc],
    unnamedCartons: 0,
    sourceRows: partial.sourceRows || [1],
  };
}

function hundredSheet(): SheetGrid {
  const rows: unknown[][] = [["Description", "HS code", "CTNS", "CBM", "KG"]];
  for (let i = 1; i <= 100; i++) {
    const kind = i % 5;
    if (kind === 0) rows.push([`Pipe threading machine ${i}`, "84597000", 1, 0.4, 80]);
    else if (kind === 1) rows.push([`Steel coil lot ${i}`, "72083900", 1, 0.8, 900]);
    else if (kind === 2) rows.push([`Office chair ${i}`, "94013000", 2, 0.3, 18]);
    else if (kind === 3) rows.push([`Ceramic tile ${i}`, "69072100", 4, 0.2, 40]);
    else rows.push([`BOPP film roll ${i}`, "39202010", 1, 0.5, 120]);
  }
  return { name: "Big list", rows };
}

describe("ACD 20-line cap and duty-safe grouping", () => {
  it("consolidates a 100-item packing list to at most 20 lines and keeps exact totals", () => {
    const result = deterministicRegroup([hundredSheet()], "hundred.xlsx");
    const ctns = 180;
    const cbm = 20 * 0.4 + 20 * 0.8 + 20 * 0.3 + 20 * 0.2 + 20 * 0.5;
    const kg = 20 * 80 + 20 * 900 + 20 * 18 + 20 * 40 + 20 * 120;
    expect(result.rawLineCount).toBe(100);
    expect(result.lines.length).toBeLessThanOrEqual(20);
    expect(result.lines.length).toBeGreaterThan(0);
    expect(result.totals.ctns).toBe(ctns);
    expect(result.totals.cbm).toBeCloseTo(cbm, 3);
    expect(result.totals.kg).toBe(kg);
    expect(result.consolidationNote).toMatch(/Consolidated 100 raw lines → \d+ ACD lines \(max 20\)/);
    expect(result.canProceed).toBe(true);
    const machine = result.lines.find((item) => /machine/i.test(`${item.desc} ${item.members.join(" ")}`));
    const chair = result.lines.find((item) => /chair/i.test(`${item.desc} ${item.members.join(" ")}`));
    expect(machine).toBeTruthy();
    expect(chair).toBeTruthy();
    expect(machine?.id).not.toBe(chair?.id);
    expect(machine?.dutyRate).not.toBe(chair?.dutyRate);
  });

  it("does not merge a 0% machine into a high-duty or excise line", () => {
    const merged = consolidateForAcd([
      line({ desc: "Air compressor machine", hs: "84148000", cbm: 2, kg: 400 }),
      line({ desc: "Office sofa furniture", hs: "94016100", cbm: 3, kg: 80 }),
      line({ desc: "Steel plate", hs: "72085100", cbm: 1, kg: 700 }),
    ]);
    expect(merged.lines).toHaveLength(3);
  });

  it("blocks Proceed when more than 20 ACD lines remain", () => {
    expect(canProceedAcd(21)).toBe(false);
    expect(canProceedAcd(20)).toBe(true);
    const names = ["Quartz", "Nylon", "Copper", "Marble", "Cotton", "Rubber", "Glass", "Leather", "Bamboo", "Ceramic", "Plastic", "Wool", "Silk", "Linen", "Granite", "Bronze", "Nickel", "Zinc", "Tin", "Lead", "Cobalt"];
    const wide = consolidateForAcd(names.map((name, index) => line({ desc: `${name} sample`, hs: `${String(index + 1).padStart(2, "0")}010000`, cbm: 1, kg: 10 })));
    expect(wide.lines.length).toBeLessThanOrEqual(20);
    expect(canProceedAcd(21)).toBe(false);
    expect(canProceedAcd(wide.lines.length)).toBe(true);
  });

  it("keeps scanner-sensitive goods visible after consolidation", () => {
    const result = deterministicRegroup([hundredSheet()]);
    const blob = result.lines.map((item) => `${item.desc} ${item.members.join(" ")}`).join(" ");
    expect(blob).toMatch(/machine/i);
    expect(blob).toMatch(/Steel coil/i);
    expect(result.lines.some((item) => item.scannerSensitive)).toBe(true);
  });
});

describe("market value and scanner chat guardrail", () => {
  it("flags BOPP film and named filling machinery", () => {
    expect(marketNoteFor({ desc: "BOPP film", descCn: "", members: [] })).toMatch(/\$1,800–\$2,200\/ton/);
    expect(marketNoteFor({ desc: "BOPP film", descCn: "", members: [] })).toMatch(/please take note/);
    expect(marketNoteFor({ desc: "Water bottle filling and rinsing machine", descCn: "", members: [] })).toMatch(/\$40,000–\$50,000/);
  });

  it("adds a Previous Values note when a past ACD matches", () => {
    const note = marketNoteFor(
      { desc: "BOPP film", descCn: "", members: [] },
      [{ description: "BOPP FILM ROLL", hsCode: "39202010", fobUsd: 4200, fobPerKgUsd: 1.9, grossKg: 2200 }],
    );
    expect(note).toMatch(/Past ACD/);
    expect(note).toMatch(/please take note/);
  });

  it("pushes back before removing a scanner-sensitive item, then removes only after confirm", async () => {
    const lines = [
      line({ desc: "Filling machine", hs: "84131100", ctns: 35, cbm: 35.36, kg: 8617 }),
      line({ desc: "Cutting wheels", hs: "68042200", ctns: 400, cbm: 8.112, kg: 8000 }),
    ];
    const first = await discussRegroup({
      message: "remove the filling machine",
      lines: [
        line({ desc: "Woodworking carving machine", hs: "84659200", ctns: 1, cbm: 11.887, kg: 1000 }),
        ...lines,
      ],
      env: {},
    });
    expect(first.changed).toBe(false);
    expect(first.lines).toHaveLength(3);
    expect(first.reply).toMatch(/Filling machine/);
    expect(first.reply).toMatch(/scanner/i);
    expect(first.reply).not.toMatch(/Are you sure .+ won't be detected by the customs scanner if we load it/);

    const second = await discussRegroup({
      message: "confirm remove",
      lines: first.lines,
      history: [{ role: "user", text: "remove the filling machine" }, { role: "assistant", text: first.reply }],
      env: {},
    });
    expect(second.changed).toBe(true);
    expect(second.lines.map((item) => item.desc)).toEqual(["Woodworking carving machine", "Cutting wheels"]);
    expect(second.totals.kg).toBe(9000);
  });
});
