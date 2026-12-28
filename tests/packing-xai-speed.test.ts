import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discussAttemptTimeoutMs,
  discussRegroup,
  fallbackDiscuss,
  gridsFromWorkbook,
  regroupPackingList,
  xaiDiscussModels,
  xaiModelSupportsReasoningEffort,
  xaiPackingModels,
} from "../src/lib/duty/packing-regroup";

const FIXTURE = path.join(__dirname, "fixtures", "ayg-loose-messy.xlsx");

async function aygBase() {
  const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
  return regroupPackingList({ sheets, file: "ayg.xlsx", env: {} });
}

describe("fast xAI packing model chain", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts explicit env models first, then fast reasoning models, and never uses high effort", () => {
    expect(xaiPackingModels({})).toEqual([
      "grok-4-1-fast-reasoning",
      "grok-4-fast-reasoning",
      "grok-4-1-fast-non-reasoning",
      "grok-3-fast",
      "grok-4.7",
    ]);
    expect(xaiPackingModels({ XAI_PACKING_MODEL: "grok-4.7", XAI_MODEL: "grok-3-fast" })[0]).toBe("grok-4.7");
    expect(xaiPackingModels({ XAI_MODEL: "custom-grok" })[0]).toBe("custom-grok");
    expect(xaiDiscussModels({})).toEqual([
      "grok-4-1-fast-non-reasoning",
      "grok-4-fast-non-reasoning",
      "grok-3-fast",
      "grok-4-1-fast-reasoning",
    ]);
    expect(discussAttemptTimeoutMs("grok-4-1-fast-non-reasoning", {}, 55_000, 3)).toBe(18_000);
    expect(discussAttemptTimeoutMs("grok-4-fast-non-reasoning", {}, 37_000, 2)).toBe(15_000);
    expect(discussAttemptTimeoutMs("grok-3-fast", {}, 22_000, 1)).toBe(12_000);
    expect(discussAttemptTimeoutMs("grok-4-1-fast-reasoning", {}, 10_000, 0)).toBe(10_000);
    expect(xaiModelSupportsReasoningEffort("grok-4-1-fast-reasoning")).toBe(true);
    expect(xaiModelSupportsReasoningEffort("grok-4.7")).toBe(true);
    expect(xaiModelSupportsReasoningEffort("grok-4-1-fast-non-reasoning")).toBe(false);
    expect(xaiModelSupportsReasoningEffort("grok-3-fast")).toBe(false);
  });

  it("sends a compact Discuss First payload and logs a successful xAI attempt", async () => {
    const base = await aygBase();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const calls: { model?: string; reasoning_effort?: string; max_tokens?: number; messages?: { content?: string }[] }[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string; reasoning_effort?: string; max_tokens?: number; messages?: { content?: string }[] };
      calls.push(body);
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: "CBM is the sum of the regrouped lines.", changed: false, lines: base.lines }) } }],
      }), { status: 200 });
    }) as typeof fetch;
    const history = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 ? "assistant" as const : "user" as const, text: `turn ${index + 1}` }));
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      history,
      previousValues: [{ description: "FILLING MACHINE", hsCode: "84131100", fobUsd: 3700, fobPerKgUsd: 0.43, grossKg: 8617 }],
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    const payload = JSON.parse(calls[0]?.messages?.[1]?.content || "{}") as {
      history?: unknown[];
      lines?: Record<string, unknown>[];
      originalLines?: Record<string, unknown>[];
      previousValues?: unknown[];
    };
    expect(chat.source).toBe("ai");
    expect(calls[0]?.model).toBe("grok-4-1-fast-non-reasoning");
    expect(calls[0]?.reasoning_effort).toBeUndefined();
    expect(calls[0]?.max_tokens).toBeGreaterThanOrEqual(2500);
    expect(calls[0]?.max_tokens).toBeLessThanOrEqual(3500);
    expect(payload.history).toHaveLength(10);
    expect(payload.lines?.[0]).toMatchObject({ index: 1, desc: base.lines[0].desc, ctns: base.lines[0].ctns });
    expect(payload.lines?.[0]).not.toHaveProperty("valueNote");
    expect(payload.lines?.[0]).not.toHaveProperty("sourceRows");
    expect(payload.lines?.[0]).not.toHaveProperty("members");
    expect(JSON.stringify(payload)).not.toMatch(/please take note/i);
    expect(info.mock.calls.flat().join("\n")).toMatch(/packing-regroup discuss xai ok model=grok-4-1-fast-non-reasoning \d+ms/);
  });

  it("moves to the next fast model after a per-attempt timeout and logs both attempts", async () => {
    const base = await aygBase();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const models: string[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string };
      models.push(String(body.model || ""));
      if (body.model === "grok-4-1-fast-non-reasoning") return new Promise(() => undefined);
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: "Second model answered.", changed: false, lines: base.lines }) } }],
      }), { status: 200 });
    }) as typeof fetch;
    const started = Date.now();
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key", PACKING_AI_TIMEOUT_MS: "40", PACKING_AI_BUDGET_MS: "400" },
      fetchImpl,
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(models[0]).toBe("grok-4-1-fast-non-reasoning");
    expect(models).toContain("grok-4-fast-non-reasoning");
    expect(chat.source).toBe("ai");
    expect(chat.reply).toMatch(/Second model answered/);
    const logs = [...error.mock.calls, ...info.mock.calls].flat().join("\n");
    expect(logs).toMatch(/packing-regroup discuss xai fail model=grok-4-1-fast-non-reasoning status=timeout \d+ms/);
    expect(logs).toMatch(/packing-regroup discuss xai ok model=grok-4-fast-non-reasoning \d+ms/);
  });

  it("logs regroup xAI failures and retries the next model after 404", async () => {
    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const models: string[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string; messages?: { content?: string }[] };
      models.push(String(body.model || ""));
      const user = JSON.parse(body.messages?.[1]?.content || "{}") as { lines?: { desc: string; ctns: number; cbm: number; kg: number; fob: number; id?: string }[] };
      if (body.model !== "grok-3-fast") return new Response("missing", { status: 404 });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ lines: user.lines, summary: "kept sheet quantities" }) } }],
      }), { status: 200 });
    }) as typeof fetch;
    const result = await regroupPackingList({
      sheets,
      file: "ayg.xlsx",
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl,
    });
    expect(models[0]).toBe("grok-4-1-fast-reasoning");
    expect(models).toContain("grok-3-fast");
    expect(result.source).toBe("ai");
    expect(result.totals.ctns).toBe(440);
    const logs = [...error.mock.calls, ...info.mock.calls].flat().join("\n");
    expect(logs).toMatch(/packing-regroup xai fail model=grok-4-1-fast-reasoning status=404 \d+ms/);
    expect(logs).toMatch(/packing-regroup xai ok model=grok-3-fast \d+ms/);
  });

  it("retries grok-4.7 with reasoning_effort low and never high", async () => {
    const attempts: { model?: string; reasoning_effort?: string }[] = [];
    const sheets = await gridsFromWorkbook(readFileSync(FIXTURE));
    const result = await regroupPackingList({
      sheets,
      file: "ayg.xlsx",
      env: { XAI_API_KEY: "test-xai-key" },
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}")) as { model?: string; reasoning_effort?: string; messages?: { content?: string }[] };
        attempts.push(body);
        if (body.model !== "grok-4.7") return new Response("missing", { status: 404 });
        if (body.reasoning_effort) return new Response("bad param", { status: 400 });
        const user = JSON.parse(body.messages?.[1]?.content || "{}") as { lines?: unknown[] };
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ lines: user.lines, summary: "kept sheet quantities" }) } }],
        }), { status: 200 });
      }) as typeof fetch,
    });
    expect(attempts.some((item) => item.model === "grok-4.7" && item.reasoning_effort === "low")).toBe(true);
    expect(attempts.some((item) => item.model === "grok-4.7" && !item.reasoning_effort)).toBe(true);
    expect(attempts.every((item) => item.reasoning_effort !== "high")).toBe(true);
    expect(result.source).toBe("ai");
  });

  it("does not starve later Discuss First models after earlier timeouts", async () => {
    const base = await aygBase();
    const models: string[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as { model?: string };
      models.push(String(body.model || ""));
      if (body.model !== "grok-3-fast") return new Promise(() => undefined);
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: "Fast model answered.", changed: false, lines: base.lines }) } }],
      }), { status: 200 });
    }) as typeof fetch;
    const started = Date.now();
    const chat = await discussRegroup({
      message: "why is CBM 58.34?",
      lines: base.lines,
      originalLines: base.originalLines,
      env: { XAI_API_KEY: "test-xai-key", PACKING_AI_TIMEOUT_MS: "30", PACKING_AI_BUDGET_MS: "400" },
      fetchImpl,
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(models.slice(0, 3)).toEqual([
      "grok-4-1-fast-non-reasoning",
      "grok-4-fast-non-reasoning",
      "grok-3-fast",
    ]);
    expect(chat.source).toBe("ai");
    expect(chat.reply).toMatch(/Fast model answered/);
  });
});

describe("fallback pendingRemoval confirmations", () => {
  it("executes a pending scanner removal on short natural confirmations", async () => {
    const base = await aygBase();
    const first = fallbackDiscuss("remove the filling machine", base);
    expect(first.changed).toBe(false);
    expect(first.pendingRemoval).toMatch(/Filling machine/i);
    for (const phrase of ["remove them", "yes remove", "go ahead", "do it", "ok remove"]) {
      const next = fallbackDiscuss(phrase, {
        ...base,
        lines: first.lines,
        pendingRemoval: first.pendingRemoval,
        history: [{ role: "user", text: "remove the filling machine" }, { role: "assistant", text: first.reply }],
      });
      expect(next.changed).toBe(true);
      expect(next.reply).not.toMatch(/I can merge, split, rename or set HS codes/);
      expect(next.lines.some((line) => /Filling machine/i.test(line.desc))).toBe(false);
      expect(next.pendingRemoval || "").toBe("");
    }
  });
});
