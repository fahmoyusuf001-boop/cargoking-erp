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
  lineNumber?: number;
  weightKg?: number;
  foldIntoDescription?: string;
};

export type ItemToRemove = {
  lineNumber: number;
  description: string;
  ctns: number;
  cbm: number;
  weightKg: number;
  foldIntoDescription: string;
};

export type PendingAction = {
  type: "remove-and-update";
  label: "Remove and Update table";
};

export type CompactFold = { remove: number; into: number; reason?: string };
export type CompactEdit = { line: number; desc?: string; hs?: string; descCn?: string };
export type CompactFoldPlan = {
  keep: number[];
  folds: CompactFold[];
  edits: CompactEdit[];
};

export type PendingFoldPlan<T extends FoldLine = FoldLine> = {
  keepCount: number;
  dropTotals: boolean;
  proposedLines: T[];
  items: FoldPreviewItem[];
  itemsToRemove: ItemToRemove[];
  pendingAction: PendingAction;
};

export const REMOVE_AND_UPDATE_ACTION: PendingAction = {
  type: "remove-and-update",
  label: "Remove and Update table",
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

const SCANNER_HINT = /\b(machines?|machinery|doors?|tiles?|motors?|electronics?|equipment|appliances?|batter(?:y|ies)|steel|metal|dense|compressor|generator|pump|inverter|transformer)\b/i;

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

function validLineCount(value: number) {
  return Number.isFinite(value) && value >= 1 && value <= 20 ? value : null;
}

function describesCurrentList(text: string, matchIndex: number, matched: string) {
  const window = text.slice(Math.max(0, matchIndex - 28), matchIndex + matched.length + 16);
  return /\b(?:seen|current|existing|regrouped|the)\b.{0,16}\b\d+\s*(?:items?|lines?)\s*list\b/i.test(window)
    || /\b\d+\s*(?:items?|lines?)\s*list\b/i.test(window);
}

export function parseTargetLineCount(message: string, history: { role: string; text: string }[] = []) {
  const texts = [message, ...[...history].reverse().filter((turn) => turn.role === "user").map((turn) => turn.text)];
  for (const text of texts) {
    const value = String(text || "");
    const patterns = [
      /\b(?:i\s+)?(?:need|want|give(?:\s+me)?)\s+(?:only\s+)?(\d+)\s*(?:main\s+)?(?:items?|lines?|rows?)?\b/i,
      /\bonly\s+(\d+)\s*(?:main\s+)?(?:items?|lines?|rows?)?\b/i,
      /\b(?:reduce|trim|cut)\s+(?:(?:the\s+)?(?:list|it|them)\s+)?(?:down\s+)?(?:to\s+)?(\d+)\b/i,
      /\b(?:keep|select|pick|choose|use)\s+(?:only\s+)?(?:the\s+)?(\d+)\b/i,
      /\btop\s+(\d+)\b/i,
      /\b(?:list of|make a list of|max(?:imum)?(?: of)?)\s*(?:the\s+)?(\d+)\s*(?:main\s+)?(?:items?|lines?|rows?)?/i,
      /\b(\d+)\s*(?:main\s+)?(?:items?|lines?)\s*(?:max|maximum)\b/i,
      /\bfirst\s+(\d+)\s*(?:lines?|items?|rows?)?/i,
      /\b(?:make|trim|cut|reduce).{0,24}\b(\d+)\b/i,
      /\b(?:lets|let's) have the (\d+)\b/i,
    ];
    for (const pattern of patterns) {
      const match = value.match(pattern);
      const count = match ? validLineCount(Number(match[1])) : null;
      if (count) return count;
    }
    const generic = value.match(/\b(\d+)\s*(?:main\s+)?(?:items?|lines?)\b/i);
    if (generic && generic.index != null && !describesCurrentList(value, generic.index, generic[0])) {
      const count = validLineCount(Number(generic[1]));
      if (count) return count;
    }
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
  return /\b(fold|trim|pick the main|make a list|remove the rest|keep (?:only )?\d+|list of \d+|items? max|only \d+|need only|give me \d+|top \d+|reduce to|select \d+|most cbm|most weight|scanner sensitive)\b/i.test(text);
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

export function lineLooksScannerSensitive(line: FoldLine) {
  if (line.scannerSensitive) return true;
  return SCANNER_HINT.test(blob(line));
}

function lineScore(line: FoldLine) {
  return (lineLooksScannerSensitive(line) ? 1_000 : 0) + (line.cbm || 0) * 1000 + (line.kg || 0);
}

export function pickKeepIndexes(lines: FoldLine[], count: number, message: string) {
  const n = Math.max(1, Math.min(count, lines.length));
  if (keepFirstN(message)) return Array.from({ length: n }, (_, index) => index);
  const indexes = lines.map((_, index) => index);
  const byCbm = [...indexes].sort((a, b) => (lines[b].cbm || 0) - (lines[a].cbm || 0) || a - b);
  const byKg = [...indexes].sort((a, b) => (lines[b].kg || 0) - (lines[a].kg || 0) || a - b);
  const scanner = indexes
    .filter((index) => lineLooksScannerSensitive(lines[index]))
    .sort((a, b) => lineScore(lines[b]) - lineScore(lines[a]) || a - b);
  const keep: number[] = [];
  const add = (index: number) => {
    if (keep.length < n && !keep.includes(index)) keep.push(index);
  };
  let cbmAt = 0;
  let kgAt = 0;
  let scanAt = 0;
  while (keep.length < n && (cbmAt < byCbm.length || kgAt < byKg.length || scanAt < scanner.length)) {
    if (cbmAt < byCbm.length) add(byCbm[cbmAt++]);
    if (keep.length >= n) break;
    if (kgAt < byKg.length) add(byKg[kgAt++]);
    if (keep.length >= n) break;
    if (scanAt < scanner.length) add(scanner[scanAt++]);
    else if (cbmAt >= byCbm.length && kgAt >= byKg.length) break;
  }
  [...indexes]
    .sort((a, b) => lineScore(lines[b]) - lineScore(lines[a]) || a - b)
    .forEach(add);
  return keep.sort((a, b) => a - b);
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

function previewItem(line: FoldLine, lineNumber: number, action: "fold" | "drop", target: string, foldIntoDescription: string): FoldPreviewItem {
  return {
    description: line.desc,
    ctns: line.ctns,
    cbm: line.cbm,
    kg: line.kg,
    action,
    target,
    lineNumber,
    weightKg: line.kg,
    foldIntoDescription,
  };
}

function itemsToRemoveFrom(items: FoldPreviewItem[]): ItemToRemove[] {
  return items.map((item, index) => ({
    lineNumber: item.lineNumber || index + 1,
    description: item.description,
    ctns: item.ctns,
    cbm: item.cbm,
    weightKg: item.weightKg ?? item.kg,
    foldIntoDescription: item.foldIntoDescription || item.target,
  }));
}

function finishPlan<T extends FoldLine>(keepCount: number, dropTotals: boolean, proposedLines: T[], items: FoldPreviewItem[]): PendingFoldPlan<T> {
  return {
    keepCount,
    dropTotals,
    proposedLines,
    items,
    itemsToRemove: itemsToRemoveFrom(items),
    pendingAction: REMOVE_AND_UPDATE_ACTION,
  };
}

function applyEdits<T extends FoldLine>(lines: T[], edits: CompactEdit[]): T[] {
  if (!edits.length) return lines;
  return lines.map((line, index) => {
    const edit = edits.find((item) => item.line === index + 1);
    if (!edit) return line;
    return {
      ...line,
      desc: edit.desc?.trim() ? edit.desc.trim().slice(0, 240) : line.desc,
      descCn: edit.descCn != null ? String(edit.descCn).slice(0, 240) : line.descCn,
      hs: edit.hs != null ? String(edit.hs).replace(/[^\d.]/g, "").slice(0, 12) : line.hs,
    };
  });
}

export function foldKeptLines<T extends FoldLine>(
  lines: T[],
  keepIndexes: number[],
  options: { dropTotals?: boolean; folds?: CompactFold[]; edits?: CompactEdit[] } = {},
): PendingFoldPlan<T> {
  const dropTotals = Boolean(options.dropTotals);
  const source = applyEdits(lines, options.edits || []);
  const uniqueKeep = [...new Set(keepIndexes.filter((index) => index >= 0 && index < source.length))].sort((a, b) => a - b);
  const keepSet = new Set(uniqueKeep);
  const kept = uniqueKeep.map((index) => ({ line: cloneLine(source[index], index), index }));
  const foldInto = new Map<number, number>();
  for (const fold of options.folds || []) {
    const removeIndex = fold.remove - 1;
    const intoIndex = fold.into - 1;
    if (keepSet.has(intoIndex) && removeIndex >= 0 && removeIndex < source.length && !keepSet.has(removeIndex)) {
      foldInto.set(removeIndex, intoIndex);
    }
  }
  const items: FoldPreviewItem[] = [];

  source.forEach((line, index) => {
    if (keepSet.has(index)) return;
    if (dropTotals) {
      items.push(previewItem(line, index + 1, "drop", "Dropped from totals", "Dropped from totals"));
      return;
    }
    const mapped = foldInto.get(index);
    const target = mapped != null
      ? kept.find((item) => item.index === mapped) || bestTarget(line, kept)
      : bestTarget(line, kept);
    const keptPos = kept.findIndex((item) => item.index === target.index);
    kept[keptPos] = { ...target, line: mergeInto(target.line, line) };
    items.push(previewItem(
      line,
      index + 1,
      "fold",
      `Fold into Line ${keptPos + 1} (${target.line.desc})`,
      target.line.desc,
    ));
  });

  return finishPlan(
    kept.length,
    dropTotals,
    kept.map((item, index) => ({ ...item.line, id: item.line.id || `g${index + 1}` }) as T),
    items,
  );
}

export function proposeFoldPlan<T extends FoldLine>(lines: T[], count: number, options: { message?: string; dropTotals?: boolean } = {}): PendingFoldPlan<T> {
  const keepIndexes = pickKeepIndexes(lines, count, options.message || "");
  return foldKeptLines(lines, keepIndexes, { dropTotals: options.dropTotals });
}

export function parseFoldPlan(value: unknown): CompactFoldPlan | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const keep = [...new Set((Array.isArray(item.keep) ? item.keep : []).map((part) => Number(part)).filter((part) => Number.isInteger(part) && part >= 1))];
  if (!keep.length) return null;
  const folds = (Array.isArray(item.folds) ? item.folds : []).map((row) => {
    const fold = (row || {}) as Record<string, unknown>;
    return {
      remove: Number(fold.remove),
      into: Number(fold.into),
      reason: typeof fold.reason === "string" ? fold.reason : undefined,
    };
  }).filter((fold) => Number.isInteger(fold.remove) && Number.isInteger(fold.into) && fold.remove >= 1 && fold.into >= 1);
  const edits = (Array.isArray(item.edits) ? item.edits : []).map((row) => {
    const edit = (row || {}) as Record<string, unknown>;
    return {
      line: Number(edit.line),
      desc: typeof edit.desc === "string" ? edit.desc : undefined,
      hs: typeof edit.hs === "string" ? edit.hs : undefined,
      descCn: typeof edit.descCn === "string" ? edit.descCn : undefined,
    };
  }).filter((edit) => Number.isInteger(edit.line) && edit.line >= 1);
  return { keep, folds, edits };
}

export function applyCompactFoldPlan<T extends FoldLine>(
  lines: T[],
  plan: CompactFoldPlan,
  options: { dropTotals?: boolean; message?: string; fallbackCount?: number } = {},
): PendingFoldPlan<T> {
  const keepIndexes = [...new Set(plan.keep.map((line) => line - 1).filter((index) => index >= 0 && index < lines.length))];
  if (!keepIndexes.length) {
    return proposeFoldPlan(lines, options.fallbackCount || Math.min(8, Math.max(1, lines.length - 1)), { message: options.message, dropTotals: options.dropTotals });
  }
  return foldKeptLines(lines, keepIndexes, { dropTotals: options.dropTotals, folds: plan.folds, edits: plan.edits });
}

export function explainKeepSelection(lines: FoldLine[], keepIndexes: number[], totals: { ctns: number; cbm: number; kg: number }) {
  const chosen = keepIndexes.map((index) => {
    const line = lines[index];
    const flags = [`${line.cbm} CBM`, `${line.kg} kg`];
    if (lineLooksScannerSensitive(line)) flags.push("scanner-sensitive");
    return `Line ${index + 1} ${line.desc} (${flags.join(", ")})`;
  });
  return `These ${keepIndexes.length} lines win on CBM, weight, and scanner sensitivity: ${chosen.join("; ")}. The remaining lines fold into them so the container stays ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`;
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
  const header = "| Line | Item | CTNS | CBM | KG | Fold into |\n| --- | --- | ---: | ---: | ---: | --- |";
  const rows = plan.items.map((item) => `| ${item.lineNumber || ""} | ${item.description} | ${item.ctns} | ${item.cbm} | ${item.kg} | ${item.action === "drop" ? item.target : (item.foldIntoDescription || item.target)} |`);
  const verb = plan.dropTotals ? "dropped" : "folded";
  return `These ${plan.items.length} items are about to be ${verb} so the list can sit at ${plan.keepCount} lines:\n${header}\n${rows.join("\n")}\nSay "Remove and Update table" or tap that button to apply it.`;
}

export function parsePendingPlan<T extends FoldLine>(value: unknown): PendingFoldPlan<T> | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const proposed = Array.isArray(item.proposedLines) ? item.proposedLines as T[] : [];
  const rawItems = Array.isArray(item.items) ? item.items as FoldPreviewItem[] : [];
  const rawRemoved = Array.isArray(item.itemsToRemove) ? item.itemsToRemove as ItemToRemove[] : [];
  if (!proposed.length || (!rawItems.length && !rawRemoved.length)) return null;
  const items = (rawItems.length ? rawItems : rawRemoved.map((row) => ({
    description: row.description,
    ctns: row.ctns,
    cbm: row.cbm,
    kg: row.weightKg,
    action: "fold" as const,
    target: row.foldIntoDescription,
    lineNumber: row.lineNumber,
    weightKg: row.weightKg,
    foldIntoDescription: row.foldIntoDescription,
  }))).map((row) => ({
    description: String(row.description || ""),
    ctns: Number(row.ctns) || 0,
    cbm: Number(row.cbm) || 0,
    kg: Number(row.kg) || 0,
    action: row.action === "drop" ? "drop" as const : "fold" as const,
    target: String(row.target || ""),
    lineNumber: Number(row.lineNumber) || undefined,
    weightKg: Number(row.weightKg ?? row.kg) || 0,
    foldIntoDescription: String(row.foldIntoDescription || row.target || ""),
  }));
  return finishPlan(Number(item.keepCount) || proposed.length, Boolean(item.dropTotals), proposed, items);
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
