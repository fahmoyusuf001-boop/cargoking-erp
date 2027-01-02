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
  xaiPackingModels,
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

  it("renames the first AYG line without treating it as a scanner removal", async () => {
    const base = deterministicRegroup(await aygSheets());
    const chat = await discussRegroup({
      message: "how about we call the first item REBAR CUTTING AND BENDING MACHINE & ACCESSORIES",
      lines: base.lines,
      originalLines: base.originalLines,
      sheets: base.sheets,
      env: {},
    });
    expect(chat.changed).toBe(true);
    expect(chat.reply).not.toMatch(/customs scanner/i);
    expect(chat.reply).not.toMatch(/Past ACD/i);
    expect(chat.reply).not.toMatch(/Market value note/i);
    expect(chat.lines).toHaveLength(4);
    expect(chat.lines[0].desc).toBe("REBAR CUTTING AND BENDING MACHINE & ACCESSORIES");
    expect(chat.lines[0].ctns).toBe(4);
    expect(chat.lines[0].cbm).toBeCloseTo(2.978, 3);
    expect(chat.lines[0].kg).toBe(1050);
    expect(chat.totals.ctns).toBe(440);
    expect(chat.totals.cbm).toBeCloseTo(58.337, 3);
    expect(chat.totals.kg).toBe(18667);
  });

  it("does not treat a Grok rename as a dropped scanner-sensitive line", async () => {
    const base = deterministicRegroup(await aygSheets());
    const renamed = base.lines.map((line, index) => index === 0
      ? { desc: "REBAR CUTTING AND BENDING MACHINE & ACCESSORIES", ctns: line.ctns, cbm: line.cbm, kg: line.kg, fob: line.fob }
      : { desc: line.desc, ctns: line.ctns, cbm: line.cbm, kg: line.kg, fob: line.fob, members: line.members, sourceRows: line.sourceRows });
    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ reply: "Renamed line 1.", changed: true, lines: renamed }) } }],
    }), { status: 200 })) as typeof fetch;
    const chat = await discussRegroup({
      message: "please tidy the first description for ACD",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(chat.reply).not.toMatch(/customs scanner/i);
    expect(chat.lines[0].desc).toMatch(/REBAR CUTTING AND BENDING MACHINE/);
    expect(chat.lines[0].kg).toBe(1050);
    expect(chat.totals.ctns).toBe(440);
    expect(chat.totals.kg).toBe(18667);
    expect(chat.lines).toHaveLength(4);
  });

  it("combines two lines without scanner push-back when cargo totals stay the same", async () => {
    const base = deterministicRegroup(await aygSheets());
    const chat = await discussRegroup({
      message: "combine line 1 and line 2",
      lines: base.lines,
      originalLines: base.originalLines,
      env: {},
    });
    expect(chat.changed).toBe(true);
    expect(chat.reply).not.toMatch(/customs scanner/i);
    expect(chat.lines.length).toBe(3);
    expect(chat.totals.ctns).toBe(440);
    expect(chat.totals.cbm).toBeCloseTo(58.337, 3);
    expect(chat.totals.kg).toBe(18667);
  });

  it("still push-backs a real scanner removal, then restores the cargo after confirm", async () => {
    const base = deterministicRegroup(await aygSheets());
    const first = await discussRegroup({
      message: "remove the filling machine",
      lines: base.lines,
      originalLines: base.originalLines,
      env: {},
    });
    expect(first.changed).toBe(false);
    expect(first.reply).toMatch(/scanner/i);
    expect(first.lines).toHaveLength(4);

    const second = await discussRegroup({
      message: "confirm remove",
      lines: first.lines,
      originalLines: base.originalLines,
      history: [{ role: "user", text: "remove the filling machine" }, { role: "assistant", text: first.reply }],
      env: {},
    });
    expect(second.changed).toBe(true);
    expect(second.lines.some((line) => /Filling machine/i.test(line.desc))).toBe(false);
    expect(second.totals.kg).toBe(10050);

    const restored = await discussRegroup({
      message: "put it back and call it FUEL DISPENSERS AND FILLING MACHINES",
      lines: second.lines,
      originalLines: base.originalLines,
      history: [
        { role: "user", text: "remove the filling machine" },
        { role: "assistant", text: first.reply },
        { role: "user", text: "confirm remove" },
        { role: "assistant", text: second.reply },
      ],
      env: {},
    });
    expect(restored.changed).toBe(true);
    expect(restored.lines).toHaveLength(4);
    expect(restored.totals.ctns).toBe(440);
    expect(restored.totals.cbm).toBeCloseTo(58.337, 3);
    expect(restored.totals.kg).toBe(18667);
    const filling = restored.lines.find((line) => line.kg === 8617);
    expect(filling?.ctns).toBe(35);
    expect(filling?.cbm).toBeCloseTo(35.36, 2);
  });

  it("does not append duplicated Past ACD or Market value notes onto chat replies", async () => {
    const base = deterministicRegroup(await aygSheets(), "ayg.xlsx");
    const previous = [{ description: "FILLING MACHINE", hsCode: "84131100", fobUsd: 3700, fobPerKgUsd: 0.4333, grossKg: 8617 }];
    const annotated = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      previousValues: previous,
      env: {},
    });
    expect(annotated.changed).toBe(false);
    expect(annotated.reply).not.toMatch(/Past ACD/i);
    expect(annotated.reply).not.toMatch(/Market value note/i);
    expect(annotated.summary).not.toMatch(/Past ACD/i);
    const filling = annotated.lines.find((line) => /Filling machine/i.test(line.desc));
    expect(filling?.valueNote).toMatch(/Market value note/);
    expect((filling?.valueNote || "").split("Past ACD").length).toBeLessThanOrEqual(2);
  });

  it("always calls live Grok for questions and edit instructions when an API key is set", async () => {
    const base = deterministicRegroup(await aygSheets());
    const calls: { model?: string; reasoning_effort?: string; messages?: { content?: string }[] }[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string; reasoning_effort?: string; messages?: { content?: string }[] };
      calls.push(body);
      const user = JSON.parse(body.messages?.[1]?.content || "{}") as { message?: string; lines?: { desc: string; ctns: number; cbm: number; kg: number; fob: number; members?: string[]; sourceRows?: number[] }[] };
      const lines = (user.lines || base.lines).map((line, index) => index === 0 && /call the first item/i.test(user.message || "")
        ? { ...line, desc: "REBAR CUTTING AND BENDING MACHINE & ACCESSORIES" }
        : line);
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: `Grok answered: ${user.message}`, changed: /call the first item/i.test(user.message || ""), pendingRemoval: "", lines }) } }],
      }), { status: 200 });
    }) as typeof fetch;

    const question = await discussRegroup({
      message: "why is CBM 58.34 and which HS should Filling machine sit under?",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    const rename = await discussRegroup({
      message: "how about we call the first item REBAR CUTTING AND BENDING MACHINE & ACCESSORIES",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(calls.length).toBe(2);
    expect(calls[0]?.model).toBe("grok-4-1-fast-non-reasoning");
    expect(calls[0]?.reasoning_effort).toBeUndefined();
    expect(calls.every((item) => item.reasoning_effort !== "high")).toBe(true);
    expect(question.reply).toMatch(/Grok answered/);
    expect(question.source).toBe("ai");
    expect(rename.lines[0].desc).toBe("REBAR CUTTING AND BENDING MACHINE & ACCESSORIES");
    expect(rename.totals.ctns).toBe(440);
    expect(rename.fallbackReason).toBe("");
  });

  it("retries xAI models and optional parameters after 400 or 404", async () => {
    expect(xaiPackingModels({ XAI_MODEL: "grok-4.3" })[0]).toBe("grok-4.3");
    const base = deterministicRegroup(await aygSheets());
    const attempts: { model?: string; reasoning_effort?: string; response_format?: unknown }[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string; reasoning_effort?: string; response_format?: unknown };
      attempts.push(body);
      if (body.model === "grok-4-1-fast-non-reasoning" && body.reasoning_effort) return new Response("bad param", { status: 400 });
      if (body.model === "grok-4-1-fast-non-reasoning") return new Response("missing model", { status: 404 });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: "CBM is the sum of the four regrouped lines.", changed: false, lines: base.lines }) } }],
      }), { status: 200 });
    }) as typeof fetch;
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(attempts[0]).toMatchObject({ model: "grok-4-1-fast-non-reasoning" });
    expect(attempts.some((item) => item.model === "grok-4-1-fast-non-reasoning" && !item.reasoning_effort)).toBe(true);
    expect(attempts.some((item) => item.model === "grok-4-fast-non-reasoning")).toBe(true);
    expect(attempts.every((item) => item.reasoning_effort !== "high")).toBe(true);
    expect(chat.source).toBe("ai");
    expect(chat.reply).toMatch(/four regrouped lines/);
  });

  it("shows a fallback notice when live Grok cannot be reached", async () => {
    const base = deterministicRegroup(await aygSheets());
    const fetchImpl = (async () => new Response("nope", { status: 503 })) as typeof fetch;
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(chat.source).toBe("fallback");
    expect(chat.fallbackReason).toMatch(/Live Grok could not be reached/);
    expect(chat.notice).toMatch(/Live Grok could not be reached/);
    expect(chat.reply).toMatch(/58\.337 CBM/);
  });
});
