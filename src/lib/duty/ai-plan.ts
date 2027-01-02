/** AI packing-list planner. The model only chooses which lines to keep. Taxes always come from calcDuty. */

import { calculatePackingPlan, type PackingPlanInput } from "./packing-plan";
import type { DutyParams } from "./engine";

export const AI_KEY_MISSING_NOTICE = "An AI API key is not configured yet. Add OPENAI_API_KEY, XAI_API_KEY or ANTHROPIC_API_KEY on Render. Manual Include / Load checkboxes still work, and a built-in planner can apply simple English or Swahili instructions.";

export type PlanDecision = { index: number; keep: boolean; reason: string };

export type AiPlanResult = ReturnType<typeof calculatePackingPlan> & {
  source: "ai" | "fallback" | "no-key";
  notice: string;
  summary: string;
  decisions: PlanDecision[];
  provider: string | null;
};

type Provider = { name: "openai" | "xai" | "anthropic"; key: string; model: string; url: string };

const HIGH_TAX = /\b(furniture|sofas?|chairs?|tables?|cabinets?|wardrobes?|plywood|boards?|mdf|particle\s*boards?|fanicha|mbao|samani)\b/i;
const LOW_TAX = /\b(machines?|machinery|equipment|mashine|vifaa|mitambo)\b/i;
const LEAVE = /\b(leave\s*out|leave\s*off|exclude|drop|omit|remove|skip|acha|toa|ondoa|usiweke|usiondoe)\b/i;
const KEEP = /\b(keep|prioriti[sz]e|include|load|weka|chagua|bakisha|hifadhi)\b/i;

export function detectAiProvider(env: NodeJS.ProcessEnv = process.env): Provider | null {
  if (env.OPENAI_API_KEY) {
    return { name: "openai", key: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || "gpt-4o-mini", url: "https://api.openai.com/v1/chat/completions" };
  }
  if (env.XAI_API_KEY) {
    return { name: "xai", key: env.XAI_API_KEY, model: env.XAI_MODEL || "grok-4.3", url: "https://api.x.ai/v1/chat/completions" };
  }
  if (env.ANTHROPIC_API_KEY) {
    return { name: "anthropic", key: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest", url: "https://api.anthropic.com/v1/messages" };
  }
  return null;
}

function parseKesCap(text: string): number | null {
  const million = text.match(/(?:under|below|max(?:imum)?|chini(?:\s+ya)?|isizidi|less\s+than)\s*(?:kes|ksh|kshs)?\s*([\d,.]+)\s*(m|million|milioni)?/i)
    || text.match(/(?:kes|ksh)\s*([\d,.]+)\s*(m|million|milioni)?/i);
  if (!million) return null;
  const raw = Number(String(million[1]).replace(/,/g, ""));
  if (!Number.isFinite(raw) || raw <= 0) return null;
  if (million[2] || (raw < 1000 && /m|million|milioni/i.test(text))) return raw * 1_000_000;
  return raw;
}

function dutyBand(text: string): { min: number; max: number } | null {
  const match = text.match(/(\d+(?:\.\d+)?)\s*%?\s*[-–to]+\s*(\d+(?:\.\d+)?)\s*%/);
  if (!match) return null;
  return { min: Number(match[1]) / 100, max: Number(match[2]) / 100 };
}

export function fallbackPlan(instructions: string, plan: ReturnType<typeof calculatePackingPlan>): { decisions: PlanDecision[]; summary: string } {
  const text = instructions.trim();
  const lower = text.toLowerCase();
  const cap = parseKesCap(text);
  const band = dutyBand(text);
  const wantsLeaveHigh = LEAVE.test(text) || /high[-\s]?tax|high[-\s]?cbm|excise/i.test(text);
  const wantsKeepLow = KEEP.test(text) || Boolean(band) || LOW_TAX.test(text);
  const decisions: PlanDecision[] = plan.lines.map((line) => {
    const high = HIGH_TAX.test(line.desc) || line.dutyRate >= 0.35 || line.excRate >= 0.2;
    const low = LOW_TAX.test(line.desc) || line.dutyRate <= 0.1;
    if (wantsLeaveHigh && high && !(wantsKeepLow && low && !HIGH_TAX.test(line.desc))) {
      return { index: line.index, keep: false, reason: high && HIGH_TAX.test(line.desc) ? "Left out: high-tax furniture, boards or similar goods." : "Left out: high duty or excise compared with the rest of the list." };
    }
    if (band && (line.dutyRate < band.min - 1e-9 || line.dutyRate > band.max + 1e-9) && !low) {
      return { index: line.index, keep: false, reason: `Left out: duty ${Math.round(line.dutyRate * 100)}% is outside the requested ${Math.round(band.min * 100)}–${Math.round(band.max * 100)}% band.` };
    }
    if (wantsKeepLow && low) return { index: line.index, keep: true, reason: "Kept: machines, equipment or a low duty rate." };
    return { index: line.index, keep: true, reason: "Kept: not flagged by the instruction." };
  });

  if (cap != null) {
    const ranked = [...plan.lines].sort((a, b) => (b.taxPerCbm || b.total) - (a.taxPerCbm || a.total));
    const included = decisions.map((item) => item.keep);
    const selectedTotal = () => calculatePackingPlan(plan.params, plan.lines, included).selected.total;
    for (const line of ranked) {
      if (selectedTotal() <= cap) break;
      if (!included[line.index]) continue;
      if (LOW_TAX.test(line.desc) && line.dutyRate <= 0.1) continue;
      included[line.index] = false;
      decisions[line.index] = { index: line.index, keep: false, reason: `Left out to keep total taxes under KES ${cap.toLocaleString("en-KE")}.` };
    }
  }

  if (!text) {
    return {
      decisions: plan.lines.map((line) => ({ index: line.index, keep: true, reason: "Kept: no instruction was given." })),
      summary: "No instruction was given, so every line stays selected.",
    };
  }

  const kept = decisions.filter((item) => item.keep).length;
  const left = decisions.length - kept;
  const sw = /\b(acha|weka|kodi|fanicha|mbao|mashine|chini)\b/i.test(lower);
  const summary = sw
    ? `Mpango: mistari ${kept} imehifadhiwa, ${left} imeondolewa. Kodi halisi zimehesabiwa na duty engine ya ERP.`
    : `Plan: keep ${kept} line${kept === 1 ? "" : "s"} and leave out ${left}. Exact KRA taxes were calculated by the ERP duty engine.`;
  return { decisions, summary };
}

export function parseAiPlan(raw: string, lineCount: number): { decisions: PlanDecision[]; summary: string } | null {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      include?: unknown;
      keep?: unknown;
      decisions?: unknown;
      reasons?: unknown;
      summary?: unknown;
    };
    const include = new Set<number>();
    const reasons = new Map<number, string>();
    const takeIndex = (value: unknown) => {
      const index = Number(value);
      return Number.isInteger(index) && index >= 0 && index < lineCount ? index : null;
    };
    if (Array.isArray(parsed.include)) {
      for (const item of parsed.include) {
        const index = takeIndex(item);
        if (index != null) include.add(index);
      }
    } else if (Array.isArray(parsed.keep)) {
      for (const item of parsed.keep) {
        const index = takeIndex(item);
        if (index != null) include.add(index);
      }
    }
    const rows = Array.isArray(parsed.decisions) ? parsed.decisions : Array.isArray(parsed.reasons) ? parsed.reasons : [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const item = row as { index?: unknown; line?: unknown; keep?: unknown; include?: unknown; reason?: unknown };
      const index = takeIndex(item.index ?? item.line);
      if (index == null) continue;
      if (item.keep === true || item.include === true) include.add(index);
      if (item.keep === false || item.include === false) include.delete(index);
      if (typeof item.reason === "string" && item.reason.trim()) reasons.set(index, item.reason.trim().slice(0, 240));
    }
    if (!include.size && !rows.length && !Array.isArray(parsed.include) && !Array.isArray(parsed.keep)) return null;
    const decisions = Array.from({ length: lineCount }, (_, index) => ({
      index,
      keep: include.has(index),
      reason: reasons.get(index) || (include.has(index) ? "Kept by the instruction." : "Left out by the instruction."),
    }));
    const summary = typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim().slice(0, 500) : `Keep ${decisions.filter((item) => item.keep).length} lines and leave out ${decisions.filter((item) => !item.keep).length}.`;
    return { decisions, summary };
  } catch {
    return null;
  }
}

function promptFor(instructions: string, plan: ReturnType<typeof calculatePackingPlan>) {
  const lines = plan.lines.map((line) => ({
    index: line.index,
    desc: line.desc,
    hs: line.hs,
    qty: line.qty,
    gw: line.gw,
    cbm: line.cbm,
    fob: line.fob,
    dutyRate: line.dutyRate,
    spec: line.spec,
    excRate: line.excRate,
    importDuty: Math.round(line.importDuty),
    excise: Math.round(line.excise),
    vat: Math.round(line.vat),
    idf: Math.round(line.idf),
    rdl: Math.round(line.rdl),
    totalTax: Math.round(line.total),
    taxPerCbm: line.taxPerCbm == null ? null : Math.round(line.taxPerCbm),
    taxPerKg: line.taxPerKg == null ? null : Math.round(line.taxPerKg),
  }));
  return {
    system: "You help Kenya customs staff choose which packing-list lines to load. You ONLY decide include vs leave out. Never calculate, invent or correct tax amounts. The ERP duty engine already calculated every tax figure. Reply with JSON only: {\"include\":[0,2],\"decisions\":[{\"index\":0,\"keep\":true,\"reason\":\"short reason\"}],\"summary\":\"short overall summary\"}. Understand English and Swahili. Use the given line index values.",
    user: JSON.stringify({ instructions, lines, fullTotalTaxKes: Math.round(plan.full.total) }),
  };
}

async function callProvider(provider: Provider, instructions: string, plan: ReturnType<typeof calculatePackingPlan>, fetchImpl: typeof fetch) {
  const prompt = promptFor(instructions, plan);
  if (provider.name === "anthropic") {
    const response = await fetchImpl(provider.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": provider.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: provider.model, max_tokens: 1200, system: prompt.system, messages: [{ role: "user", content: prompt.user }] }),
    });
    if (!response.ok) throw new Error(`AI provider returned ${response.status}`);
    const body = await response.json() as { content?: { text?: string }[] };
    return body.content?.map((part) => part.text || "").join("\n") || "";
  }
  const response = await fetchImpl(provider.url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${provider.key}` },
    body: JSON.stringify({
      model: provider.model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
    }),
  });
  if (!response.ok) throw new Error(`AI provider returned ${response.status}`);
  const body = await response.json() as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content || "";
}

export async function planPackingList(input: {
  instructions: string;
  params: Partial<DutyParams>;
  lines: PackingPlanInput[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<AiPlanResult> {
  const plan = calculatePackingPlan(input.params, input.lines);
  const fallback = fallbackPlan(input.instructions, plan);
  const apply = (decisions: PlanDecision[], summary: string, source: AiPlanResult["source"], notice: string, provider: string | null): AiPlanResult => {
    const included = plan.lines.map((line) => decisions.find((item) => item.index === line.index)?.keep ?? true);
    return { ...calculatePackingPlan(input.params, input.lines, included), source, notice, summary, decisions, provider };
  };

  const provider = detectAiProvider(input.env || process.env);
  if (!provider) return apply(fallback.decisions, fallback.summary, "no-key", AI_KEY_MISSING_NOTICE, null);

  try {
    const raw = await callProvider(provider, input.instructions, plan, input.fetchImpl || fetch);
    const parsed = parseAiPlan(raw, plan.lines.length);
    if (!parsed) return apply(fallback.decisions, fallback.summary, "fallback", "The AI reply could not be read, so the built-in planner applied the instructions. Taxes were still calculated by the ERP duty engine.", provider.name);
    return apply(parsed.decisions, parsed.summary, "ai", "", provider.name);
  } catch {
    return apply(fallback.decisions, fallback.summary, "fallback", "The AI service could not be reached, so the built-in planner applied the instructions. Taxes were still calculated by the ERP duty engine.", provider.name);
  }
}
