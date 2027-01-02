export type PackingLine = {
  description: string;
  grossKg?: number | null;
  undeclared?: boolean;
};

const GENERIC = new Set(["steel", "iron", "machine", "machines", "parts", "part", "with", "and", "the", "for"]);

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function norm(value: string): string {
  return value.toLowerCase().replace(/不报/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

function kg(value: number): string {
  return `${Math.round(value).toLocaleString("en-KE")} kg`;
}

function weight(line: { grossKg?: number | null }): number {
  const value = Number(line.grossKg);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function totalKg(lines: { grossKg?: number | null }[], fallback?: number | null): number {
  const summed = lines.reduce((sum, line) => sum + weight(line), 0);
  if (summed > 0) return summed;
  const given = Number(fallback);
  return Number.isFinite(given) && given > 0 ? given : 0;
}

export function isUndeclared(line: PackingLine): boolean {
  return Boolean(line.undeclared) || /不报|not declared|undeclared/i.test(line.description);
}

function tokens(value: string): string[] {
  return norm(value).split(" ").filter((word) => word.length >= 4 && !GENERIC.has(word) && !/^\d+$/.test(word));
}

function related(packing: string, acd: string): boolean {
  const left = norm(packing);
  const right = norm(acd);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 6 && right.includes(left)) return true;
  if (right.length >= 6 && left.includes(right)) return true;
  const needed = tokens(packing);
  if (!needed.length) return false;
  const have = new Set(tokens(acd));
  return needed.every((word) => have.has(word) || right.includes(word));
}

function names(lines: PackingLine[]): string {
  return lines.map((line) => clean(line.description).replace(/\s*不报\s*/g, " ").trim()).filter(Boolean).join(", ");
}

export function packingAcdComment(input: {
  plLines?: PackingLine[];
  acdLines?: { description: string; grossKg?: number | null }[];
  plTotalKg?: number | null;
  acdTotalKg?: number | null;
  noInvoice?: boolean;
}): string {
  const plLines = (input.plLines || []).filter((line) => clean(line.description));
  const acdLines = (input.acdLines || []).filter((line) => clean(line.description));
  if (!plLines.length && !(Number(input.plTotalKg) > 0)) return "";
  const plKg = totalKg(plLines, input.plTotalKg);
  const acdKg = totalKg(acdLines, input.acdTotalKg);
  const missing = plLines.filter((line) => !acdLines.some((acd) => related(line.description, acd.description)));
  const invented = acdLines.filter((line) => !plLines.some((pl) => related(pl.description, line.description)));
  const undeclaredMissing = missing.filter(isUndeclared);
  const declaredMissing = missing.filter((line) => !isUndeclared(line));
  const closeTotals = plKg > 0 && acdKg > 0 && Math.abs(plKg - acdKg) <= Math.max(50, plKg * 0.01);
  const notes: string[] = [];
  if (input.noInvoice) notes.push("No commercial invoice.");
  if (plLines.length > 0 && plLines.length < acdLines.length && invented.length > 0 && (closeTotals || plKg === 0 || acdKg === 0)) {
    const only = plLines.length === 1 ? `PL lists only ${clean(plLines[0].description)}${plKg ? ` (${kg(plKg)})` : ""}` : `PL lists ${plLines.length} items${plKg ? ` (${kg(plKg)})` : ""}`;
    notes.push(`Weights appear made up/split: ${only}, while ACD splits the same weight across ${acdLines.length} descriptions`);
  }
  if (plKg > 0 && acdKg > 0 && !closeTotals) {
    notes.push(`PL total weight is ${kg(plKg)} and ACD total weight is ${kg(acdKg)}.`);
  } else if (plKg > 0 && acdKg > 0 && Math.abs(plKg - acdKg) >= 20 && (missing.length > 0 || invented.length > 0)) {
    notes.push(`PL total weight is ${kg(plKg)} and ACD total weight is ${kg(acdKg)}.`);
  }
  if (undeclaredMissing.length) {
    notes.push(`${names(undeclaredMissing)} ${undeclaredMissing.length === 1 ? "is" : "are"} marked not declared on the PL and missing from the ACD.`);
  }
  if (declaredMissing.length) {
    notes.push(`${names(declaredMissing)} ${declaredMissing.length === 1 ? "is" : "are"} on the PL and missing from the ACD.`);
  }
  if (notes.length === (input.noInvoice ? 1 : 0)) notes.push("PL and ACD match.");
  return notes.join(" ");
}

export function suppliedComment(row: Record<string, unknown>): string {
  return clean(row.comment || row.plComment || row.auditComment);
}
