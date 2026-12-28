import { describe, expect, it } from "vitest";
import { discussRegroup, totalsOf, type RegroupLine } from "../src/lib/duty/packing-regroup";
import { claimedListChange, proposeFoldPlan } from "../src/lib/duty/packing-fold";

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
    ["Courier parcels", "98000000", 3, 0.1, 21],
    ["Gift samples", "98000000", 8, 0.45, 42],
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

describe("Discuss First fold preview and apply", () => {
  it("folds 20 lines down to 8 and keeps container totals", async () => {
    const lines = twentyLines();
    const totals = totalsOf(lines);
    expect(totals.ctns).toBe(932);
    expect(totals.cbm).toBeCloseTo(71.15, 3);
    expect(totals.kg).toBe(26713);

    const folded = await discussRegroup({
      message: "fold lines 9-20 into the first 8 now",
      lines,
      originalLines: lines,
      env: {},
    });
    expect(folded.changed).toBe(true);
    expect(folded.lines).toHaveLength(8);
    expect(folded.totals.ctns).toBe(932);
    expect(folded.totals.cbm).toBeCloseTo(71.15, 3);
    expect(folded.totals.kg).toBe(26713);
  });

  it("previews items about to be folded and applies them after Remove and Update table", async () => {
    const lines = twentyLines();
    const preview = await discussRegroup({
      message: "lets pick the main items and the scanner sensitive items to make a list of 8 items max.",
      lines,
      originalLines: lines,
      env: {},
    });
    expect(preview.changed).toBe(false);
    expect(preview.lines).toHaveLength(20);
    expect(preview.pendingPlan?.items.length).toBe(12);
    expect(preview.pendingPlan?.items[0]).toEqual(expect.objectContaining({
      description: expect.any(String),
      ctns: expect.any(Number),
      cbm: expect.any(Number),
      kg: expect.any(Number),
      action: "fold",
      target: expect.stringMatching(/Fold into Line/),
    }));
    expect(preview.reply).toMatch(/Courier parcels|about to be folded/i);
    expect(preview.reply).not.toMatch(/^(Trimmed|Selected)/i);

    const applied = await discussRegroup({
      message: "Remove and Update table",
      lines: preview.lines,
      originalLines: lines,
      pendingPlan: preview.pendingPlan,
      history: [
        { role: "user", text: "lets pick the main items and the scanner sensitive items to make a list of 8 items max." },
        { role: "assistant", text: preview.reply },
      ],
      env: {},
    });
    expect(applied.changed).toBe(true);
    expect(applied.lines).toHaveLength(8);
    expect(applied.totals.ctns).toBe(932);
    expect(applied.totals.cbm).toBeCloseTo(71.15, 3);
    expect(applied.totals.kg).toBe(26713);
    expect(applied.pendingPlan).toBeNull();

    const previewAgain = await discussRegroup({
      message: "lets use 8 main items",
      lines,
      originalLines: lines,
      env: {},
    });
    const confirmed = await discussRegroup({
      message: "remove them",
      lines: previewAgain.lines,
      originalLines: lines,
      pendingPlan: previewAgain.pendingPlan,
      env: {},
    });
    expect(confirmed.changed).toBe(true);
    expect(confirmed.lines).toHaveLength(8);
  });

  it("applies the production trim follow-up even when live Grok returns the old 20 lines", async () => {
    const lines = twentyLines();
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        reply: "Trimmed the list to the first 8 lines as requested.",
        changed: false,
        lines,
      }) } }],
    }), { status: 200 })) as typeof fetch;

    const trimmed = await discussRegroup({
      message: "remove the rest from the list. lets have the 8",
      lines,
      originalLines: lines,
      history: [
        { role: "user", text: "lets pick the main items and the scanner sensitive items to make a list of 8 items max." },
        { role: "assistant", text: "Selected the 8 key lines for the ACD pattern list." },
      ],
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(trimmed.source).toBe("ai");
    expect(trimmed.changed).toBe(true);
    expect(trimmed.lines).toHaveLength(8);
    expect(trimmed.totals.ctns).toBe(932);
    expect(trimmed.totals.cbm).toBeCloseTo(71.15, 3);
    expect(trimmed.totals.kg).toBe(26713);
  });

  it("does not let Grok claim Trimmed or Selected when the table did not change", async () => {
    const lines = twentyLines();
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        reply: "Selected the 8 key lines and trimmed the list.",
        changed: false,
        lines,
      }) } }],
    }), { status: 200 })) as typeof fetch;
    const chat = await discussRegroup({
      message: "why is CBM 71.15?",
      lines,
      originalLines: lines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(chat.changed).toBe(false);
    expect(chat.lines).toHaveLength(20);
    expect(chat.reply).toMatch(/list is unchanged/i);
    expect(chat.reply).not.toMatch(/Selected the 8|Trimmed|trimmed the list/i);
    expect(claimedListChange("Trimmed the list to the first 8 lines as requested.")).toBe(true);
    expect(claimedListChange("Selected the 8 key lines.")).toBe(true);
  });

  it("folds dropped Grok lines instead of silently keeping the previous 20", async () => {
    const lines = twentyLines();
    const kept = lines.slice(0, 8);
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        reply: "Updated the pattern list to the 8 main lines.",
        changed: true,
        updatedLines: kept,
      }) } }],
    }), { status: 200 })) as typeof fetch;
    const chat = await discussRegroup({
      message: "fold the extra lines into 8 kept lines now",
      lines,
      originalLines: lines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(chat.changed).toBe(true);
    expect(chat.lines).toHaveLength(8);
    expect(chat.totals.ctns).toBe(932);
    expect(chat.totals.kg).toBe(26713);
  });

  it("builds a fold plan that names the target line for courier parcels", () => {
    const plan = proposeFoldPlan(twentyLines(), 8, { message: "make a list of 8 items max" });
    const courier = plan.items.find((item) => /Courier parcels/i.test(item.description));
    expect(courier).toMatchObject({ ctns: 3, cbm: 0.1, kg: 21, action: "fold" });
    expect(courier?.target).toMatch(/Fold into Line \d+/);
    expect(totalsOf(plan.proposedLines).ctns).toBe(932);
  });
});
