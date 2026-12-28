/** Clearing-agent rules for ACD pattern lists: 20-line cap, duty-safe grouping, market notes, scanner guardrail. */

import { ratePackingLine } from "./packing-plan";
import { isScannerSensitive } from "@/lib/scanner-risk";

export const ACD_LINE_CAP = 20;

export type AcdRuleLine = {
  id: string;
  desc: string;
  descCn: string;
  hs: string;
  hsHint: string;
  ctns: number;
  qty: number;
  cbm: number;
  kg: number;
  fob: number;
  members: string[];
  unnamedCartons: number;
  sourceRows: number[];
  scannerSensitive?: boolean;
  valueNote?: string;
  dutyRate?: number;
  excRate?: number;
};

export type PreviousValueHint = {
  description: string;
  hsCode: string;
  fobUsd: number | null;
  fobPerKgUsd: number | null;
  grossKg: number | null;
};

const MARKET: { test: RegExp; note: string }[] = [
  { test: /bottle.{0,24}(fill|rins)|fill.{0,24}rins|rinsing\s*machine/i, note: "Market value note: Water bottle filling & rinsing machine typically $40,000–$50,000 — please take note" },
  { test: /filling\s*machine|fuel\s*dispens|加油机/i, note: "Market value note: Filling machine / fuel dispenser is named machinery with a checkable market value — please take note before declaring FOB" },
  { test: /\bbopp\b/i, note: "Market value note: ~$1,800–$2,200/ton — please take note; declaring far below market carries high KRA uplift risk" },
  { test: /steel\s*coils?|hrc\s*coil|galvanised\s*coil/i, note: "Market value note: steel coils typically about $550–$850/ton — please take note; declaring far below market carries high KRA uplift risk" },
  { test: /\bh-?beams?\b|\bi-?beams?\b/i, note: "Market value note: H-beams are a traded steel commodity — please take note of the current $/ton benchmark before declaring FOB" },
  { test: /\bpvc\b|\bresin\b|\bhdpe\b|\bldpe\b|\bpp\s*granule/i, note: "Market value note: PVC / resin is a traded commodity — please take note of the current $/ton benchmark" },
  { test: /paper\s*rolls?|kraft\s*paper|newsprint/i, note: "Market value note: paper rolls are a traded commodity — please take note of the current $/ton benchmark" },
  { test: /\btiles?\b|ceramic\s*tile/i, note: "Market value note: tiles have a checkable market range — please take note before declaring FOB" },
  { test: /\btyres?\b|\btires?\b/i, note: "Market value note: tyres have a checkable market range — please take note before declaring FOB" },
  { test: /furniture|sofa|wardrobe|cabinet/i, note: "Market value note: furniture often sits near a KES 2M / 40ft benchmark — please take note" },
];

const ACCESSORY = /\b(accessor(?:y|ies)|spare\s*parts?|cables?|bolts?|nuts?|washers?|fittings?|tool\s*kits?|manuals?)\b/i;
const DENSE = /\b(steel|iron|metal|coil|beam|hardware|motor|pump|compressor|generator|batter(?:y|ies)|tyres?|tires?)\b/i;

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

export function dutyBracket(line: Pick<AcdRuleLine, "desc" | "descCn" | "hs" | "kg" | "cbm" | "fob">) {
  const rated = ratePackingLine({ desc: `${line.desc} ${line.descCn || ""}`, hs: line.hs, gw: line.kg, cbm: line.cbm, fob: line.fob });
  const chapter = (line.hs || "").replace(/\D/g, "").slice(0, 2) || "00";
  return {
    duty: rated.duty,
    exc: rated.excRate || 0,
    chapter,
    key: `${chapter}|d${rated.duty}|e${rated.excRate || 0}`,
  };
}

export function lineIsScannerSensitive(line: Pick<AcdRuleLine, "desc" | "descCn" | "hs" | "cbm" | "kg" | "members">) {
  const text = `${line.desc} ${line.descCn || ""} ${(line.members || []).join(" ")}`;
  if (isScannerSensitive({ desc: text, hs: line.hs })) return true;
  if (DENSE.test(text)) return true;
  if ((line.cbm || 0) >= 5) return true;
  if ((line.kg || 0) >= 500 && (line.cbm || 0) > 0 && line.kg / line.cbm >= 400) return true;
  if (/\b(machines?|machinery|equipment|motors?|pumps?|compressors?|generators?)\b/i.test(text)) return true;
  return false;
}

export function marketNoteFor(line: Pick<AcdRuleLine, "desc" | "descCn" | "members">, previous: PreviousValueHint[] = []) {
  const text = `${line.desc} ${line.descCn || ""} ${(line.members || []).join(" ")}`;
  const builtIn = MARKET.find((item) => item.test.test(text))?.note || "";
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4).slice(0, 4);
  const hit = previous.find((row) => {
    const hay = `${row.description} ${row.hsCode}`.toLowerCase();
    return words.some((word) => hay.includes(word));
  });
  const past = hit && (hit.fobUsd || hit.fobPerKgUsd)
    ? `Past ACD: similar goods were declared around ${hit.fobPerKgUsd ? `$${hit.fobPerKgUsd}/kg` : `USD ${hit.fobUsd}`} — please take note`
    : "";
  return dedupeAdvisoryNotes([builtIn, past].filter(Boolean).join(" · "));
}

export function dedupeAdvisoryNotes(note: string) {
  const parts = String(note || "")
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return [...new Set(parts)].join(" · ");
}

export function annotateAcdLines<T extends AcdRuleLine>(lines: T[], previous: PreviousValueHint[] = []): T[] {
  return lines.map((line) => {
    const bracket = dutyBracket(line);
    return {
      ...line,
      dutyRate: bracket.duty,
      excRate: bracket.exc,
      scannerSensitive: lineIsScannerSensitive(line),
      valueNote: marketNoteFor(line, previous),
    };
  });
}

function mergeLines(group: AcdRuleLine[], label?: string): AcdRuleLine {
  const first = group[0];
  const members = [...new Set(group.flatMap((line) => line.members.length ? line.members : [line.desc]))];
  const desc = label || (group.length === 1 ? first.desc : members.slice(0, 4).join(", ") + (members.length > 4 ? ` + ${members.length - 4} similar` : ""));
  return {
    ...first,
    desc,
    descCn: [...new Set(group.map((line) => line.descCn).filter(Boolean))].join("，"),
    hs: group.find((line) => line.hs)?.hs || "",
    hsHint: group.find((line) => line.hsHint)?.hsHint || "",
    ctns: round3(group.reduce((sum, line) => sum + line.ctns, 0)),
    qty: round3(group.reduce((sum, line) => sum + line.qty, 0)),
    cbm: round3(group.reduce((sum, line) => sum + line.cbm, 0)),
    kg: round3(group.reduce((sum, line) => sum + line.kg, 0)),
    fob: Math.round(group.reduce((sum, line) => sum + line.fob, 0) * 100) / 100,
    members,
    unnamedCartons: group.reduce((sum, line) => sum + line.unnamedCartons, 0),
    sourceRows: group.flatMap((line) => line.sourceRows),
  };
}

function isAccessory(line: AcdRuleLine) {
  return ACCESSORY.test(`${line.desc} ${line.descCn}`) || ((line.cbm || 0) > 0 && line.cbm < 0.15 && (line.kg || 0) < 40 && !lineIsScannerSensitive(line));
}

export function consolidateForAcd<T extends AcdRuleLine>(lines: T[]): { lines: T[]; rawLineCount: number; consolidated: boolean } {
  const rawLineCount = lines.length;
  if (lines.length <= ACD_LINE_CAP) return { lines: annotateAcdLines(lines), rawLineCount, consolidated: false };

  const working = lines.map((line) => ({ ...line, members: line.members.slice() }));
  const parents = working.filter((line) => !isAccessory(line));
  const accessories = working.filter((line) => isAccessory(line));
  const absorbed = new Set<AcdRuleLine>();
  for (const accessory of accessories) {
    const bracket = dutyBracket(accessory).key;
    const parent = parents
      .filter((line) => dutyBracket(line).key === bracket)
      .sort((a, b) => (b.cbm + b.kg / 1000) - (a.cbm + a.kg / 1000))[0];
    if (!parent) continue;
    parent.ctns = round3(parent.ctns + accessory.ctns);
    parent.qty = round3(parent.qty + accessory.qty);
    parent.cbm = round3(parent.cbm + accessory.cbm);
    parent.kg = round3(parent.kg + accessory.kg);
    parent.fob = Math.round((parent.fob + accessory.fob) * 100) / 100;
    parent.members = [...parent.members, accessory.desc];
    parent.sourceRows = [...parent.sourceRows, ...accessory.sourceRows];
    if (!/accessor/i.test(parent.desc)) parent.desc = `${parent.desc} (+ accessories)`;
    absorbed.add(accessory);
  }

  const remaining = working.filter((line) => !absorbed.has(line));
  const groups = new Map<string, AcdRuleLine[]>();
  for (const line of remaining) {
    const bracket = dutyBracket(line).key;
    // Keep the shipment's weight and CBM drivers on their own ACD lines so Kenya filing still names them.
    const driver = (line.cbm || 0) >= 5 || (line.kg || 0) >= 5000;
    const key = driver ? `${bracket}|driver:${line.id || line.desc}` : bracket;
    const list = groups.get(key) || [];
    list.push(line);
    groups.set(key, list);
  }

  let merged = [...groups.values()].map((group) => mergeLines(group));
  merged.sort((a, b) => (b.cbm + b.kg / 1000) - (a.cbm + a.kg / 1000));

  // If still over the cap, merge the smallest compatible groups only. Never cross duty/excise brackets.
  const isDriver = (line: AcdRuleLine) => (line.cbm || 0) >= 5 || (line.kg || 0) >= 5000;
  while (merged.length > ACD_LINE_CAP) {
    let best: { i: number; j: number; size: number } | null = null;
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        if (isDriver(merged[i]) || isDriver(merged[j])) continue;
        if (dutyBracket(merged[i]).key !== dutyBracket(merged[j]).key) continue;
        const size = merged[i].cbm + merged[j].cbm;
        if (!best || size < best.size) best = { i, j, size };
      }
    }
    if (!best) {
      for (let i = 0; i < merged.length; i++) {
        for (let j = i + 1; j < merged.length; j++) {
          if (isDriver(merged[i]) || isDriver(merged[j])) continue;
          const size = merged[i].cbm + merged[j].cbm;
          if (!best || size < best.size) best = { i, j, size };
        }
      }
    }
    if (!best) break;
    const combined = mergeLines([merged[best.i], merged[best.j]]);
    merged = merged.filter((_, index) => index !== best!.i && index !== best!.j);
    merged.push(combined);
  }

  const keptScanner = lines.filter((line) => lineIsScannerSensitive(line)).map((line) => line.desc.toLowerCase());
  for (const name of keptScanner) {
    const present = merged.some((line) => `${line.desc} ${line.members.join(" ")}`.toLowerCase().includes(name.slice(0, 18)));
    if (!present) {
      const original = lines.find((line) => line.desc.toLowerCase() === name);
      if (original) merged.push(original);
    }
  }

  return {
    lines: annotateAcdLines(merged.map((line, index) => ({ ...line, id: `g${index + 1}` })) as T[]),
    rawLineCount,
    consolidated: merged.length < rawLineCount,
  };
}

export function consolidationNote(rawLineCount: number, acdLineCount: number) {
  if (rawLineCount > acdLineCount) return `Consolidated ${rawLineCount} raw lines → ${acdLineCount} ACD lines (max ${ACD_LINE_CAP})`;
  return `${acdLineCount} ACD line${acdLineCount === 1 ? "" : "s"} (max ${ACD_LINE_CAP})`;
}

export function canProceedAcd(lineCount: number) {
  return lineCount > 0 && lineCount <= ACD_LINE_CAP;
}

const REMOVE = /\b(remove|delete|drop|exclude|leave\s*out|take\s*off)\b/i;
const CONFIRM = /\b(confirm(?:\s+remove|\s+removal)?|won'?t be loaded|will not be loaded|not be loaded|yes[, ]+(?:remove|drop|do it|go ahead)|go ahead|do it|still (?:remove|drop)|take it off|remove\s+(?:them|it|that|those)|yes\s+remove|ok(?:ay)?\s+remove)\b/i;

export function scannerRemovalTarget(message: string, lines: AcdRuleLine[]) {
  if (/\b(call|rename|name|reword|combine|merge|split|restore|put\s+back)\b/i.test(message) && !REMOVE.test(message) && !CONFIRM.test(message)) return null;
  if (!REMOVE.test(message) && !CONFIRM.test(message)) return null;
  const lower = message.toLowerCase();
  const sensitive = lines.filter((line) => line.scannerSensitive || lineIsScannerSensitive(line));
  const generic = new Set(["machine", "machinery", "goods", "sample", "item", "line", "carton", "cartons"]);
  let best: { line: AcdRuleLine; score: number } | null = null;
  for (const line of sensitive) {
    const words = `${line.desc} ${line.members.join(" ")}`.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && !generic.has(word));
    const score = words.filter((word) => lower.includes(word)).length;
    if (score > 0 && (!best || score > best.score)) best = { line, score };
  }
  if (best) return best.line;
  if (/\bmotors?\b/i.test(message)) return sensitive.find((line) => /motor/i.test(`${line.desc} ${line.members.join(" ")}`)) || null;
  if (sensitive.length === 1) return sensitive[0];
  return null;
}

export function scannerPushback(item: string) {
  return `${item} is the kind of dense or named machinery that still shows on a Mombasa customs scanner even if we leave it off the ACD pattern list. I would keep it declared. If you still want it off the list, say so clearly and I will take it off.`;
}

export function pendingScannerRemoval(history: { role: string; text: string }[] | undefined, pendingRemoval = "") {
  if (pendingRemoval.trim()) return pendingRemoval.trim();
  const last = [...(history || [])].reverse().find((turn) => turn.role === "assistant");
  if (!last?.text) return "";
  const canned = last.text.match(/Are you sure (.+?) won't be detected by the customs scanner/i);
  if (canned?.[1]) return canned[1];
  if (!/scanner|declar/i.test(last.text)) return "";
  const named = last.text.match(/^(.+?) is the kind of dense/i) || last.text.match(/\b(?:keep|declare|include)\s+(.+?)(?:\.|,|$)/i);
  return named?.[1]?.trim() || last.text.slice(0, 80);
}

export function userConfirmedRemoval(message: string, pending: string) {
  if (!pending) return false;
  const text = String(message || "").trim();
  if (!text) return false;
  if (CONFIRM.test(text)) return true;
  if (/\b(yes|yeah|yep|ok(?:ay)?|sure|proceed|confirmed)\b/i.test(text)) return true;
  return /^(?:please\s+)?(?:remove them|yes remove|go ahead|do it|ok remove|okay remove)\.?$/i.test(text);
}
