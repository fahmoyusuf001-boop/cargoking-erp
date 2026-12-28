/** Fold extra ACD lines into kept lines so container totals stay intact. */

export type FoldLine = {
  id: string;
  desc: string;
  descCn: string;
  hs: string;
  hsHint?: string;
  ctns: number;
  qty: number;
  cbm: number;
  kg: number;
  fob: number;
  members: string[];
  unnamedCartons: number;
  sourceRows: number[];
  scannerSensitive?: boolean;
};

export type FoldPreviewItem = {
  description: string;
  ctns: number;
  cbm: number;
  kg: number;
  action: "fold" | "drop";
  target: string;
};

export type PendingFoldPlan<T extends FoldLine = FoldLine> = {
  keepCount: number;
  dropTotals: boolean;
  proposedLines: T[];
  items: FoldPreviewItem[];
};

const CATEGORY: { name: string; test: RegExp }[] = [
  { name: "machine", test: /machine|machinery|equipment|dispenser|cutter|bender|compressor|generator|motor|pump/i },
  { name: "steel", test: /steel|iron|rebar|coil|beam|pipe|metal/i },
  { name: "plastic", test: /plastic|bopp|pvc|resin|hdpe|ldpe|film|polymer/i },
  { name: "textile", test: /textile|fabric|cloth|garment|cotton|apparel/i },
  { name: "furniture", test: /furniture|sofa|chair|table|cabinet|wardrobe/i },
  { name: "tile", test: /tile|ceramic|porcelain/i },
  { name: "paper", test: /paper|carton board|kraft/i },
  { name: "parcel", test: /parcel|courier|sample|gift|package/i },
  { name: "food", test: /food|rice|sugar|flour|oil|beverage/i },
];

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function blob(line: FoldLine) {
  return `${line.desc} ${line.descCn} ${(line.members || []).join(" ")}`;
}

function chapter(hs: string) {
  return String(hs || "").replace(/\D/g, "").slice(0, 2);
}

function categoryOf(line: FoldLine) {
  const text = blob(line);
  return CATEGORY.find((item) => item.test.test(text))?.name || "";
}

function words(line: FoldLine) {
  return blob(line).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
}

export function parseTargetLineCount(message: string, history: { role: string; text: string }[] = []) {
  const texts = [message, ...[...history].reverse().filter((turn) => turn.role === "user").map((turn) => turn.text)];
  for (const text of texts) {
    const value = String(text || "");
    const match = value.match(/\b(?:list of|to|have|keep|use|pick|select|max(?:imum)?(?: of)?)\s*(?:the\s+)?(\d+)\s*(?:main\s+)?(?:items?|lines?|rows?)?/i)
      || value.match(/\b(\d+)\s*(?:main\s+)?(?:items?|lines?)\s*(?:max|maximum)?/i)
      || value.match(/\bfirst\s+(\d+)\s*(?:lines?|items?|rows?)?/i)
      || value.match(/\b(?:make|trim|cut|reduce).{0,24}\b(\d+)\b/i);
    const count = match ? Number(match[1]) : NaN;
    if (Number.isFinite(count) && count >= 1 && count <= 20) return count;
  }
  return null;
}

export function wantsDropTotals(message: string) {
  return /\b(won'?t be loaded|will not be loaded|not be loaded|drop (?:their |the )?(?:weight|cbm|ctns|cartons|totals?)|leave (?:them|it) off the totals?|exclude (?:their |the )?(?:weight|cbm|cartons))\b/i.test(message);
}

export function wantsImmediateApply(message: string) {
  const text = String(message || "");
  if (/\bremove and update table\b/i.test(text)) return true;
  if (/\bnow\b/i.test(text) && /\b(fold|merge|trim|keep|remove|drop|update|apply)\b/i.test(text)) return true;
  if (/\bfold lines?\s+\d+/i.test(text)) return true;
  return false;
}

export function wantsTrimOrFold(message: string) {
  const text = String(message || "");
  if (parseTargetLineCount(text)) return true;
  return /\b(fold|trim|pick the main|make a list|remove the rest|keep (?:only )?\d+|list of \d+|items? max)\b/i.test(text);
}

export function wantsApplyTrim(message: string, history: { role: string; text: string }[] = [], pendingPlan?: PendingFoldPlan | null) {
  if (wantsImmediateApply(message)) return true;
  if (pendingPlan && userConfirmedPlan(message)) return true;
  if (/\bremove the rest\b/i.test(message)) return true;
  if (/\b(?:lets|let's) have the \d+\b/i.test(message) && parseTargetLineCount("", history)) return true;
  return false;
}

export function userConfirmedPlan(message: string) {
  const text = String(message || "").trim();
  if (!text) return false;
  if (/\bremove and update table\b/i.test(text)) return true;
  if (/^(?:please\s+)?(?:yes|yeah|yep|ok(?:ay)?|sure|proceed|confirmed|go ahead|do it|remove them|yes remove|ok remove|okay remove|apply(?: it| that)?|update(?: the)? table)\.?$/i.test(text)) return true;
  if (/\b(yes|yeah|yep|ok(?:ay)?|sure|go ahead|do it|remove them|confirm(?:ed)?)\b/i.test(text) && text.length < 80) return true;
  return false;
}

export function keepFirstN(message: string) {
  return /\bfirst\s+\d+\b/i.test(message) || /\btrim(?:med)? the list to the first\b/i.test(message);
}

function lineScore(line: FoldLine) {
  return (line.scannerSensitive ? 1_000_000 : 0) + (line.cbm || 0) * 1000 + (line.kg || 0);
}

export function pickKeepIndexes(lines: FoldLine[], count: number, message: string) {
  const n = Math.max(1, Math.min(count, lines.length));
  if (keepFirstN(message)) return Array.from({ length: n }, (_, index) => index);
  return lines
    .map((line, index) => ({ index, score: lineScore(line) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, n)
    .map((item) => item.index)
    .sort((a, b) => a - b);
}

function foldScore(removed: FoldLine, kept: FoldLine) {
  let score = 0;
  const removedChapter = chapter(removed.hs);
  const keptChapter = chapter(kept.hs);
  if (removedChapter && removedChapter === keptChapter) score += 12;
  const removedCat = categoryOf(removed);
  const keptCat = categoryOf(kept);
  if (removedCat && removedCat === keptCat) score += 8;
  const keptWords = new Set(words(kept));
  score += words(removed).filter((word) => keptWords.has(word)).length * 3;
  if (keptCat === "machine" && removedCat !== "machine") score -= 6;
  if (Boolean(removed.scannerSensitive) === Boolean(kept.scannerSensitive)) score += 1;
  score -= Math.min(4, (kept.members || []).length * 0.35);
  score += Math.min(1, (kept.cbm || 0) / 20);
  return score;
}

function bestTarget<T extends FoldLine>(removed: FoldLine, kept: { line: T; index: number }[]) {
  let best = kept[0];
  let bestScore = -1;
  for (const candidate of kept) {
    const score = foldScore(removed, candidate.line);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function cloneLine<T extends FoldLine>(line: T, index: number): T {
  return {
    ...line,
    id: line.id || `g${index + 1}`,
    members: [...(line.members || [])],
    sourceRows: [...(line.sourceRows || [])],
  } as T;
}

function mergeInto<T extends FoldLine>(target: T, extra: T): T {
  const members = [...new Set([...(target.members.length ? target.members : [target.desc]), extra.desc, ...(extra.members || [])])];
  return {
    ...target,
    descCn: [target.descCn, extra.descCn].filter(Boolean).join("，"),
    ctns: round3((target.ctns || 0) + (extra.ctns || 0)),
    qty: round3((target.qty || target.ctns || 0) + (extra.qty || extra.ctns || 0)),
    cbm: round3((target.cbm || 0) + (extra.cbm || 0)),
    kg: round3((target.kg || 0) + (extra.kg || 0)),
    fob: round2((target.fob || 0) + (extra.fob || 0)),
    members,
    unnamedCartons: (target.unnamedCartons || 0) + (extra.unnamedCartons || 0),
    sourceRows: [...(target.sourceRows || []), ...(extra.sourceRows || [])],
  } as T;
}

export function proposeFoldPlan<T extends FoldLine>(lines: T[], count: number, options: { message?: string; dropTotals?: boolean } = {}): PendingFoldPlan<T> {
  const dropTotals = Boolean(options.dropTotals);
  const keepIndexes = pickKeepIndexes(lines, count, options.message || "");
  const keepSet = new Set(keepIndexes);
  const kept = keepIndexes.map((index) => ({ line: cloneLine(lines[index], index), index }));
  const items: FoldPreviewItem[] = [];

  lines.forEach((line, index) => {
    if (keepSet.has(index)) return;
    if (dropTotals) {
      items.push({
        description: line.desc,
        ctns: line.ctns,
        cbm: line.cbm,
        kg: line.kg,
        action: "drop",
        target: "Dropped from totals",
      });
      return;
    }
    const target = bestTarget(line, kept);
    const keptPos = kept.findIndex((item) => item.index === target.index);
    kept[keptPos] = { ...target, line: mergeInto(target.line, line) };
    items.push({
      description: line.desc,
      ctns: line.ctns,
      cbm: line.cbm,
      kg: line.kg,
      action: "fold",
      target: `Fold into Line ${keptPos + 1} (${target.line.desc})`,
    });
  });

  return {
    keepCount: kept.length,
    dropTotals,
    proposedLines: kept.map((item, index) => ({ ...item.line, id: item.line.id || `g${index + 1}` }) as T),
    items,
  };
}

export function foldRemovedIntoKept<T extends FoldLine>(current: T[], kept: T[]): T[] {
  if (!kept.length) return current;
  const used = new Set<number>();
  const next = kept.map((line, index) => cloneLine(line, index));
  current.forEach((line) => {
    const match = next.findIndex((candidate, index) => {
      if (used.has(index)) return false;
      if (line.id && candidate.id && line.id === candidate.id) return true;
      return candidate.desc === line.desc;
    });
    if (match >= 0) {
      used.add(match);
      next[match] = {
        ...next[match],
        members: next[match].members.length ? next[match].members : line.members,
        sourceRows: next[match].sourceRows.length ? next[match].sourceRows : line.sourceRows,
        descCn: next[match].descCn || line.descCn,
        hs: next[match].hs || line.hs,
      } as T;
    }
  });
  current.forEach((line) => {
    const present = next.some((candidate) => (line.id && candidate.id === line.id) || candidate.desc === line.desc || (line.sourceRows || []).some((row) => (candidate.sourceRows || []).includes(row)));
    if (present) return;
    const target = bestTarget(line, next.map((item, index) => ({ line: item, index })));
    next[target.index] = mergeInto(next[target.index], line);
  });
  return next;
}

export function formatFoldPreview(plan: PendingFoldPlan) {
  const header = "| Item | CTNS | CBM | KG | Action |\n| --- | ---: | ---: | ---: | --- |";
  const rows = plan.items.map((item) => `| ${item.description} | ${item.ctns} | ${item.cbm} | ${item.kg} | ${item.action === "drop" ? item.target : item.target} |`);
  const verb = plan.dropTotals ? "dropped" : "folded";
  return `These ${plan.items.length} items are about to be ${verb} so the list can sit at ${plan.keepCount} lines:\n${header}\n${rows.join("\n")}\nSay "Remove and Update table" or tap that button to apply it.`;
}

export function parsePendingPlan<T extends FoldLine>(value: unknown): PendingFoldPlan<T> | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const proposed = Array.isArray(item.proposedLines) ? item.proposedLines as T[] : [];
  const items = Array.isArray(item.items) ? item.items as FoldPreviewItem[] : [];
  if (!proposed.length || !items.length) return null;
  return {
    keepCount: Number(item.keepCount) || proposed.length,
    dropTotals: Boolean(item.dropTotals),
    proposedLines: proposed,
    items: items.map((row) => ({
      description: String(row.description || ""),
      ctns: Number(row.ctns) || 0,
      cbm: Number(row.cbm) || 0,
      kg: Number(row.kg) || 0,
      action: row.action === "drop" ? "drop" : "fold",
      target: String(row.target || ""),
    })),
  };
}

export function extractDiscussLines(parsed: Record<string, unknown> | null) {
  if (!parsed) return null;
  const keys = ["lines", "updatedLines", "updated_lines", "newLines", "acdLines", "pattern", "items", "patternLines"];
  for (const key of keys) {
    const value = parsed[key];
    if (Array.isArray(value) && value.length) return value;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const rows = Object.values(value as Record<string, unknown>);
      if (rows.length && rows.every((row) => row && typeof row === "object")) return rows;
    }
  }
  return null;
}

export function claimedListChange(reply: string) {
  return /\b(trimmed|selected|removed|folded|merged|updated|kept the \d+|list updated|got it|i(?:'ve| have) (?:updated|combined|renamed|removed|restored|trimmed|selected|folded|merged)|combined rebar|renamed line)\b/i.test(reply);
}
