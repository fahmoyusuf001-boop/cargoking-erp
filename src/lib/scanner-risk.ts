export type DocLine = {
  desc?: string;
  description?: string;
  hs?: string;
  hsCode?: string;
  qty?: number | string | null;
  gw?: number | string | null;
  grossKg?: number | null;
  fob?: number | string | null;
};

const KEYWORDS = /\b(machinery|machines?|steel|iron|rails?|pipes?|coils?|beams?|sheets?|motors?|engines?|generators?|transformers?|compressors?|pumps?|batter(?:y|ies)|lithium|inverters?|solar(?:\s+panels?)?|electronics?|hardware|spare\s*parts?|tyres?|tires?|chemicals?|vehicles?|vehicle\s*parts?)\b/i;
const CHAPTERS = new Set(["28", "29", "38", "40", "72", "73", "84", "85", "87"]);

function text(line: DocLine): string {
  return String(line.desc || line.description || "").trim();
}

function hs(line: DocLine): string {
  return String(line.hs || line.hsCode || "").replace(/\D/g, "");
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function isScannerSensitive(line: DocLine): boolean {
  const code = hs(line);
  return KEYWORDS.test(text(line)) || CHAPTERS.has(code.slice(0, 2));
}

function matchLine(original: DocLine, acd: DocLine[]): DocLine | undefined {
  const code = hs(original);
  if (code) {
    const byHs = acd.find((item) => hs(item).slice(0, 6) === code.slice(0, 6) && hs(item));
    if (byHs) return byHs;
  }
  const words = norm(text(original)).split(" ").filter((word) => word.length >= 4);
  return acd.find((item) => {
    const other = norm(text(item));
    return words.length > 0 && words.filter((word) => other.includes(word)).length >= Math.min(2, words.length);
  });
}

export function compareOriginalToAcd(original: DocLine[], acd: DocLine[]): { notes: string[]; scanner: string[] } {
  const notes: string[] = [];
  const scanner: string[] = [];
  const originalKg = original.reduce((sum, line) => sum + num(line.gw ?? line.grossKg), 0);
  const acdKg = acd.reduce((sum, line) => sum + num(line.gw ?? line.grossKg), 0);
  if (originalKg > 0 && acdKg > 0 && acdKg < originalKg) {
    notes.push(`Total weight on the ACD is ${acdKg.toLocaleString("en-KE")} kg. The Original PL shows ${originalKg.toLocaleString("en-KE")} kg.`);
  }
  for (const line of original) {
    if (!text(line)) continue;
    const match = matchLine(line, acd);
    const label = `${text(line)}${hs(line) ? ` (HS ${hs(line)})` : ""}`;
    if (!match) {
      if (isScannerSensitive(line)) scanner.push(`${label} is on the Original PL or Invoice and is not on the ACD sheet.`);
      else notes.push(`${label} is on the Original PL or Invoice and is not on the ACD sheet.`);
      continue;
    }
    const originalWeight = num(line.gw ?? line.grossKg);
    const acdWeight = num(match.gw ?? match.grossKg);
    if (originalWeight > 0 && acdWeight > 0 && acdWeight < originalWeight) {
      notes.push(`${label}: ACD weight ${acdWeight.toLocaleString("en-KE")} kg is lower than the Original PL weight ${originalWeight.toLocaleString("en-KE")} kg.`);
    }
    if (norm(text(line)) && norm(text(match)) && norm(text(line)) !== norm(text(match))) {
      notes.push(`Item name on the ACD is "${text(match)}". The Original PL or Invoice says "${text(line)}".`);
    }
  }
  return { notes, scanner };
}

export function scannerRiskItems(original: DocLine[], acd: DocLine[]): string[] {
  return compareOriginalToAcd(original, acd).scanner;
}
