import type { AcdComparison } from "@/lib/acd-compare";
import type { PreviousRow } from "@/lib/previous-values";

const CONTAINER = /^(?:\d+x\d{2}(?:ft)?|\d{2}ft)$/;

export type SearchHit<T> = {
  rows: T[];
  related: boolean;
  keywords: string[];
};

export function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/\*/g, "x").replace(/[^a-z0-9]+/g, " ").trim();
}

export function queryTokens(query: string): string[] {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}

export function isContainerToken(token: string): boolean {
  return CONTAINER.test(token.replace(/\s+/g, ""));
}

export function relatedKeywords(query: string): string[] {
  const tokens = queryTokens(query);
  if (!tokens.some(isContainerToken)) return [];
  return tokens.filter((token) => !isContainerToken(token));
}

export function relatedKeywordLabel(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const kept = words.filter((word) => !isContainerToken(normalizeSearch(word)));
  return kept.join(" ") || relatedKeywords(query).join(" ");
}

function tokenInHay(hay: string, token: string): boolean {
  if (hay.includes(token)) return true;
  if (token.length >= 4 && token.endsWith("s") && hay.includes(token.slice(0, -1))) return true;
  if (!/[a-z]/.test(token)) {
    const digits = token.replace(/\D/g, "");
    return digits.length >= 4 && hay.replace(/\D/g, "").includes(digits);
  }
  return false;
}

export function matchesSearchText(haystack: string, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const hay = normalizeSearch(haystack);
  return tokens.every((token) => tokenInHay(hay, token));
}

export function comparisonHaystack(row: AcdComparison): string {
  return `${row.searchText} ${row.consignee} ${row.clientGroup} ${row.reference} ${row.comment || ""} ${row.lines.map((line) => `${line.description} ${line.hsCode}`).join(" ")}`;
}

export function pastAcdHaystack(row: PreviousRow): string {
  const parsed = row.consignee.trim() || `${row.reference} ${row.sourceLabel}`.split(/[^A-Za-z0-9]+/).find((part) => /[A-Za-z]/.test(part) && !/^(acd|duty|idf|mix|replace)$/i.test(part) && !/^\d/.test(part)) || "";
  return `${row.searchText} ${row.description} ${row.hsCode} ${row.correctedHs} ${row.clientGroup} ${row.reference} ${row.consignee} ${parsed} ${row.sourceLabel} ${row.containers}`;
}

function searchRows<T>(rows: T[], query: string, haystack: (row: T) => string): SearchHit<T> {
  const tokens = queryTokens(query);
  const exact = rows.filter((row) => matchesSearchText(haystack(row), tokens));
  if (exact.length || !query.trim()) return { rows: exact, related: false, keywords: tokens };
  const keywords = relatedKeywords(query);
  if (!keywords.length) return { rows: exact, related: false, keywords: tokens };
  return {
    rows: rows.filter((row) => matchesSearchText(haystack(row), keywords)),
    related: true,
    keywords,
  };
}

export function searchComparisons(rows: AcdComparison[], query: string): SearchHit<AcdComparison> {
  return searchRows(rows, query, comparisonHaystack);
}

export function searchPastAcd(rows: PreviousRow[], query: string): SearchHit<PreviousRow> {
  return searchRows(rows, query, pastAcdHaystack);
}

export function searchPreviousRows(rows: PreviousRow[], query: string): SearchHit<PreviousRow> {
  return searchRows(rows, query, pastAcdHaystack);
}

export function relatedSearchNote(query: string, comparisonRelated: boolean, pastRelated: boolean, keywords: string[]): string {
  if (!comparisonRelated && !pastRelated) return "";
  const shown = relatedKeywordLabel(query) || keywords.join(" ") || query;
  return `No exact match for ${query} — showing related past records for ${shown}`;
}
