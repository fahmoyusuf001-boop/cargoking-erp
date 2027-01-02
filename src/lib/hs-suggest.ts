/** Suggest an HS code from past entries. Nothing here writes a saved code. */

export type HsFact = {
  rowId: string;
  description: string;
  key: string;
  tokens: string[];
  hs: string;
  duty: number | null;
  date: string | null;
  client: string;
  corrected: boolean;
};

export type HsCandidate = {
  hs: string;
  duty: number | null;
  confidence: number;
  count: number;
  dutyShare: number;
  lastDate: string | null;
  clients: string[];
  source: "correction" | "history" | "keyword" | "chapter";
  label?: string;
};

export type HsAlarm = {
  text: string;
  suggested: string;
  duty: number | null;
  count: number;
  confidence: number;
  source: HsCandidate["source"];
};

type ChapterRule = { test: RegExp; chapters: string[]; label: string };

/** Obvious chapter checks. A steel description in chapter 94 is wrong even with little history. */
export const HS_CHAPTERS: ChapterRule[] = [
  { test: /\b(steels?|pig iron|cast iron|iron ore|iron rods?|iron bars?|iron sheets?|angle iron|hrc|rebars?|galvanis\w*|billets?|h-?beams?|i-?beams?|angle steels?)\b/i, chapters: ["72", "73"], label: "72/73" },
  { test: /\b(?:furniture|armchairs?|mattresses?|prefab(?:ricated)?|pre-?fab|sofas?(?!\s+covers?))\b/i, chapters: ["94"], label: "94" },
  { test: /\b(garlic|onions?|shallots?)\b/i, chapters: ["07"], label: "07" },
];

/** Taken from the previous-values file: a real correction, or a description that uses one code almost every time. */
export const HS_KEYWORDS: { phrase: string; hs: string; duty: number | null }[] = [
  { phrase: "steel wool", hs: "7323109000", duty: 35 },
  { phrase: "polyethylene", hs: "39011000", duty: 0 },
  { phrase: "steel roll", hs: "72123000", duty: 35 },
  { phrase: "steel plate", hs: "72085400", duty: 10 },
  { phrase: "steel pipe", hs: "73049000", duty: 10 },
  { phrase: "angle steel", hs: "72169900", duty: 35 },
  { phrase: "rock wool board", hs: "68061000", duty: 25 },
];

const STOP = new Set(["and", "the", "for", "with", "from", "per", "kg", "pcs", "of"]);

export function hsDigits(value: string | null | undefined): string {
  return (value || "").replace(/\D/g, "");
}

export function descriptionTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((word) => (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word))
    .filter((word) => word.length >= 3 && !STOP.has(word));
}

export function descriptionKey(value: string): string {
  return descriptionTokens(value).join(" ");
}

type Bucket = { key: string; tokens: string[]; facts: HsFact[] };
type Vote = { weight: number; count: number; duty: Map<number, number>; lastDate: string | null; clients: Set<string>; corrections: number };
type Score = { pool: number; votes: Map<string, Vote> };

export type HsIndex = {
  facts: HsFact[];
  byRow: Map<string, HsFact>;
  byKey: Map<string, Bucket>;
  scores: Map<string, Score>;
};

export function buildHsIndex(rows: { rowId: string; description: string; hsCode: string; correctedHs?: string; correctedDutyPct?: number | null; importDutyPct?: number | null; recordDate?: string | null; clientGroup?: string; consignee?: string }[]): HsIndex {
  const facts: HsFact[] = [];
  const byRow = new Map<string, HsFact>();
  const grouped = new Map<string, Bucket>();
  for (const row of rows) {
    const tokens = descriptionTokens(row.description);
    if (!tokens.length) continue;
    const corrected = Boolean(hsDigits(row.correctedHs));
    const hs = hsDigits(corrected ? row.correctedHs : row.hsCode);
    if (hs.length < 4) continue;
    const fact: HsFact = {
      rowId: row.rowId,
      description: row.description,
      key: tokens.join(" "),
      tokens,
      hs,
      duty: corrected ? row.correctedDutyPct ?? row.importDutyPct ?? null : row.importDutyPct ?? null,
      date: row.recordDate || null,
      client: row.clientGroup || row.consignee || "",
      corrected,
    };
    facts.push(fact);
    byRow.set(fact.rowId, fact);
    const bucket = grouped.get(fact.key) || { key: fact.key, tokens: fact.tokens, facts: [] };
    bucket.facts.push(fact);
    grouped.set(fact.key, bucket);
  }
  return { facts, byRow, byKey: grouped, scores: new Map() };
}

function sameDescription(a: string[], b: string[]): boolean {
  return a.join(" ") === b.join(" ");
}

function recency(date: string | null): number {
  const year = Number((date || "").slice(0, 4));
  if (year >= 2026) return 1.5;
  if (year >= 2025) return 1.2;
  return 1;
}

function chapterOf(hs: string): string {
  return hsDigits(hs).slice(0, 2);
}

const NOT_RAW_METAL = /\b(machines?|motors?|pumps?|appliances?|electric|hand-?held|accessories|fittings?|hooks?|bolts?|nails?|curtains?|rails?|tools?)\b/i;

export function chapterHint(description: string): { chapters: string[]; label: string } | null {
  const hits = HS_CHAPTERS.filter((rule) => {
    if (!rule.test.test(description)) return false;
    if (rule.chapters.includes("72") && NOT_RAW_METAL.test(description)) return false;
    return true;
  });
  if (!hits.length) return null;
  return {
    chapters: [...new Set(hits.flatMap((rule) => rule.chapters))],
    label: hits.map((rule) => rule.label).join("/"),
  };
}

function emptyVote(): Vote {
  return { weight: 0, count: 0, duty: new Map(), lastDate: null, clients: new Set(), corrections: 0 };
}

function addVote(votes: Map<string, Vote>, hs: string, weight: number, duty: number | null, date: string | null, client: string, correction: boolean, counted = true) {
  const code = hsDigits(hs);
  if (code.length < 4) return;
  const vote = votes.get(code) || emptyVote();
  vote.weight += weight;
  if (counted) vote.count += 1;
  if (correction) vote.corrections += 1;
  if (duty != null) vote.duty.set(duty, (vote.duty.get(duty) || 0) + weight);
  if (date && (!vote.lastDate || date > vote.lastDate)) vote.lastDate = date;
  if (client) vote.clients.add(client);
  votes.set(code, vote);
}

function factWeight(fact: HsFact, exact: boolean): number {
  return recency(fact.date) * (fact.corrected ? 3 : 1) * (exact ? 1.4 : 1);
}

function matchingBuckets(index: HsIndex, tokens: string[]): Bucket[] {
  const bucket = index.byKey.get(tokens.join(" "));
  return bucket ? [bucket] : [];
}

function scoreDescription(index: HsIndex, tokens: string[]): Score {
  const key = tokens.join(" ");
  const cached = index.scores.get(key);
  if (cached) return cached;
  const votes = new Map<string, Vote>();
  let pool = 0;
  for (const bucket of matchingBuckets(index, tokens)) {
    const exact = bucket.key === key;
    for (const fact of bucket.facts) {
      pool += 1;
      addVote(votes, fact.hs, factWeight(fact, exact), fact.duty, fact.date, fact.client, fact.corrected);
    }
  }
  const score = { pool, votes };
  index.scores.set(key, score);
  return score;
}

function withoutRow(score: Score, fact: HsFact, tokens: string[]): Score {
  const votes = new Map<string, Vote>();
  for (const [hs, vote] of score.votes) {
    votes.set(hs, { ...vote, duty: new Map(vote.duty), clients: new Set(vote.clients) });
  }
  const vote = votes.get(fact.hs);
  if (!vote) return { pool: score.pool, votes };
  const exact = fact.key === tokens.join(" ");
  const weight = factWeight(fact, exact);
  vote.weight -= weight;
  vote.count -= 1;
  if (fact.corrected) vote.corrections -= 1;
  if (fact.duty != null) {
    const left = (vote.duty.get(fact.duty) || 0) - weight;
    if (left <= 0.001) vote.duty.delete(fact.duty);
    else vote.duty.set(fact.duty, left);
  }
  if (vote.count <= 0 && vote.weight <= 0.001) votes.delete(fact.hs);
  return { pool: Math.max(0, score.pool - 1), votes };
}

export function suggestHs(index: HsIndex, description: string, exceptRowId?: string): HsCandidate[] {
  const tokens = descriptionTokens(description);
  if (!tokens.length) return [];
  const base = scoreDescription(index, tokens);
  const skipped = exceptRowId ? index.byRow.get(exceptRowId) : undefined;
  const score = skipped && sameDescription(tokens, skipped.tokens) ? withoutRow(base, skipped, tokens) : base;
  const votes = new Map<string, Vote>();
  for (const [hs, vote] of score.votes) votes.set(hs, { ...vote, duty: new Map(vote.duty), clients: new Set(vote.clients) });
  const phraseKey = tokens.join(" ");
  for (const keyword of HS_KEYWORDS) {
    if (descriptionKey(keyword.phrase) !== phraseKey) continue;
    const code = hsDigits(keyword.hs);
    if (score.pool > 0 && !votes.has(code)) continue;
    addVote(votes, keyword.hs, 2, keyword.duty, null, "", false, false);
  }
  const total = [...votes.values()].reduce((sum, vote) => sum + vote.weight, 0);
  const ranked = [...votes.entries()].map(([hs, vote]) => {
    const dutyEntry = [...vote.duty.entries()].sort((a, b) => b[1] - a[1])[0];
    const dutyWeight = [...vote.duty.values()].reduce((sum, value) => sum + value, 0);
    const confidence = total > 0 ? Math.round((vote.weight / total) * 100) / 100 : 0;
    return {
      hs,
      duty: dutyEntry?.[0] ?? null,
      dutyShare: dutyEntry && dutyWeight > 0 ? dutyEntry[1] / dutyWeight : 0,
      confidence,
      count: vote.count,
      lastDate: vote.lastDate,
      clients: [...vote.clients].slice(0, 3),
      source: (vote.corrections > 0 ? "correction" : vote.count === 0 ? "keyword" : "history") as HsCandidate["source"],
    };
  }).sort((a, b) => b.confidence - a.confidence || b.count - a.count || a.hs.localeCompare(b.hs));
  const chapter = chapterHint(description);
  if (chapter && !ranked.length) {
    return [{ hs: chapter.chapters[0], duty: null, dutyShare: 0, confidence: 0.4, count: 0, lastDate: null, clients: [], source: "chapter", label: `chapter ${chapter.label}` }];
  }
  return ranked;
}

function suggestionLabel(candidates: HsCandidate[]): string {
  const top = candidates[0];
  if (!top) return "";
  if (top.source === "chapter") return top.label || `chapter ${top.hs}`;
  if (top.confidence >= 0.6) {
    return top.duty == null ? top.hs : `${top.hs} (${top.duty}%)`;
  }
  const headings: string[] = [];
  for (const candidate of candidates) {
    const heading = hsDigits(candidate.hs).slice(0, 4);
    if (heading.length < 4 || headings.includes(heading)) continue;
    headings.push(heading);
    if (headings.length === 3) break;
  }
  return headings.join("/");
}

export function hsAlarm(index: HsIndex, input: { description: string; hs: string; duty?: number | null; rowId?: string; corrected?: boolean }): HsAlarm | null {
  if (input.corrected) return null;
  const entered = hsDigits(input.hs);
  if (entered.length < 4) return null;
  const description = (input.description || "").trim();
  if (descriptionTokens(description).length === 0) return null;
  const candidates = suggestHs(index, description, input.rowId);
  const top = candidates[0];
  const chapter = chapterHint(description);
  const chapterWrong = Boolean(chapter && !chapter.chapters.includes(chapterOf(entered)));
  if (!top && !chapterWrong) return null;
  const tokens = descriptionTokens(description);
  const scored = scoreDescription(index, tokens);
  const skipped = input.rowId ? index.byRow.get(input.rowId) : undefined;
  const pool = skipped && sameDescription(tokens, skipped.tokens) ? Math.max(0, scored.pool - 1) : scored.pool;
  const count = top?.source === "chapter" ? 0 : pool;
  if (!top) return null;
  const suggestedDigits = hsDigits(top.hs);
  const fullDiffers = top.source !== "chapter" && suggestedDigits !== entered;
  const consensus = top.source === "correction" || top.source === "keyword" || (top.confidence >= 0.6 && count >= 3);
  const dutyClear = top.duty != null && input.duty != null && top.dutyShare >= 0.75 && Math.abs(top.duty - input.duty) >= 5;
  const hsWrong = chapterWrong || (fullDiffers && consensus);
  const dutyWrong = !hsWrong && dutyClear && consensus;
  if (!hsWrong && !dutyWrong) return null;
  const label = suggestionLabel(candidates);
  const basis = count > 0 ? `based on ${count} similar ${count === 1 ? "entry" : "entries"}` : top.source === "chapter" ? "no similar entries yet" : "based on a known description";
  return {
    text: `${hsWrong ? "HS code possibly incorrect" : "HS duty possibly incorrect"} - suggested ${label} (${basis})`,
    suggested: top.source === "chapter" ? "" : top.hs,
    duty: top.duty,
    count,
    confidence: top.confidence,
    source: chapterWrong && count === 0 ? "chapter" : top.source,
  };
}
