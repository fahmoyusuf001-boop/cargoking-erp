import {
  SPARE_CATEGORY_SEED,
  SPARE_PART_TYPE_SEED,
  nextSpareFitsCode,
  spareDisplayName,
  spareSearchKey,
  spareTextMatches,
} from "@/lib/spares-catalog";

export type SpareInvoiceLine = {
  description: string;
  qty: number;
  unit: string;
  rateKes: number;
  valueKes: number;
  qtyRateOk: boolean;
};

export type SpareInvoicePart = {
  id: string;
  code: string;
  name: string;
  aliases: string[];
  category: string;
  fits: string;
  unit: string;
  costKes: number;
  lastPoCostKes: number;
};

export type SpareInvoiceMatch = SpareInvoiceLine & {
  confidence: "exact" | "likely" | "new";
  partId: string | null;
  code: string;
  name: string;
  category: string;
  fits: string;
  skip: boolean;
  hint: string;
  proposedCode: string;
  proposedName: string;
  proposedCategory: string;
  proposedFits: string;
};

function money(value: string): number {
  const n = Math.round(Number(String(value).replace(/,/g, "")));
  return Number.isFinite(n) ? n : 0;
}

function qtyOf(value: string): number {
  const n = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function spareInvoiceLineOk(qty: number, rateKes: number, valueKes: number): boolean {
  return Math.abs(Math.round(qty * rateKes) - Math.round(valueKes)) <= 1;
}

function splitCsv(row: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of row) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

export function parseSpareInvoiceText(text: string): { lines: SpareInvoiceLine[]; totalKes: number | null; supplier: string } {
  const rows = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const supplier = rows.find((line) => /ali shidiye|supplier/i.test(line) && !/total/i.test(line) && !/\d{2,}/.test(line)) || "";
  const lines: SpareInvoiceLine[] = [];
  let totalKes: number | null = null;
  for (const row of rows) {
    if (/^(item|description|qty|quantity|rate|value|unit)\b/i.test(row) && !/\d/.test(row.replace(/,/g, ""))) continue;
    const total = row.match(/^(?:grand\s*)?total\b[^0-9]*([0-9][0-9,]*(?:\.\d+)?)/i);
    if (total) {
      totalKes = money(total[1]);
      continue;
    }
    const cells = row.includes(",") ? splitCsv(row) : row.split(/\s{2,}|\t/).map((cell) => cell.trim()).filter(Boolean);
    const numbers = (cells.length >= 4 ? cells : [...row.matchAll(/([0-9]+(?:\.\d+)?)/g)].map((match) => match[1]))
      .filter((cell) => /^[0-9][0-9,]*(?:\.\d+)?$/.test(cell));
    if (numbers.length < 3) continue;
    const valueKes = money(numbers[numbers.length - 1]);
    const rateKes = money(numbers[numbers.length - 2]);
    const qty = qtyOf(numbers[numbers.length - 3]);
    if (!(qty > 0) || !(rateKes > 0) || !(valueKes > 0)) continue;
    let description = cells.length >= 4 ? cells[0] : row.replace(/([0-9]+(?:\.\d+)?)/g, " ").replace(/\s+/g, " ").trim();
    description = description.replace(/^(item|description)\s*/i, "").trim();
    if (!description || /^(grand\s*)?total$/i.test(description)) continue;
    const unitMatch = row.match(/\b(pcs|pc|set|sets|roll|metre|meter|ltr|kg|pair)\b/i);
    lines.push({
      description,
      qty,
      unit: unitMatch ? unitMatch[1].toLowerCase().replace(/^pc$/, "pcs") : "pcs",
      rateKes,
      valueKes,
      qtyRateOk: spareInvoiceLineOk(qty, rateKes, valueKes),
    });
  }
  return { lines, totalKes, supplier: supplier.slice(0, 80) };
}

function guessCategory(description: string): { category: string; prefix: string; fits: string; partType: string } {
  const text = description.toLowerCase();
  for (const [prefix, types] of Object.entries(SPARE_PART_TYPE_SEED)) {
    const hit = types.find((type) => text.includes(type.name.toLowerCase()) || (type.aliases || []).some((alias) => text.includes(alias.toLowerCase())));
    if (!hit) continue;
    const category = SPARE_CATEGORY_SEED.find((item) => item.prefix === prefix);
    if (category) return { category: category.name, prefix, fits: category.defaultFits, partType: hit.name };
  }
  if (/oil filter|kichujio/.test(text)) return { category: "Filters", prefix: "FLT", fits: "PRIME_MOVER", partType: "Oil filter" };
  if (/filter/.test(text)) return { category: "Filters", prefix: "FLT", fits: "PRIME_MOVER", partType: "Filter" };
  if (/brake|lining|pad/.test(text)) return { category: "Brakes", prefix: "BRK", fits: "BOTH", partType: "Brake pad" };
  if (/hose|pipe/.test(text)) return { category: "Hoses, pipes & fittings", prefix: "HOS", fits: "BOTH", partType: "Hose" };
  return { category: "General", prefix: "GEN", fits: "BOTH", partType: description.split(/\s+/).slice(0, 4).join(" ") || "Part" };
}

function proposedName(description: string, partType: string): string {
  const rest = description.replace(new RegExp(partType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(/^[\s–-]+/, "").trim();
  return spareDisplayName({ partType, makeModel: rest && spareSearchKey(rest) !== spareSearchKey(partType) ? rest : "" });
}

export function matchSpareInvoiceLines(lines: SpareInvoiceLine[], parts: SpareInvoicePart[], codes: string[]): SpareInvoiceMatch[] {
  const used = [...codes];
  return lines.map((line) => {
    const key = spareSearchKey(line.description);
    const exact = parts.find((part) =>
      part.code.toUpperCase() === line.description.trim().toUpperCase()
      || spareSearchKey(part.name) === key
      || part.aliases.some((alias) => spareSearchKey(alias) === key),
    );
    const likely = !exact
      ? parts.find((part) => spareTextMatches(`${part.code} ${part.name} ${part.aliases.join(" ")}`, line.description))
      : null;
    const picked = exact || likely || null;
    const guess = guessCategory(line.description);
    const proposedCode = nextSpareFitsCode(guess.prefix, guess.fits, used);
    const proposed = {
      proposedCode,
      proposedName: proposedName(line.description, guess.partType),
      proposedCategory: guess.category,
      proposedFits: guess.fits,
    };
    if (picked) {
      return {
        ...line,
        confidence: exact ? "exact" : "likely",
        partId: picked.id,
        code: picked.code,
        name: picked.name,
        category: picked.category,
        fits: picked.fits,
        unit: picked.unit || line.unit,
        skip: false,
        hint: exact ? "Matched existing part" : "Likely match",
        ...proposed,
      };
    }
    used.push(proposedCode);
    const costHint = parts.find((part) => (part.lastPoCostKes || part.costKes) > 0 && (part.lastPoCostKes || part.costKes) === line.rateKes);
    return {
      ...line,
      confidence: "new",
      partId: null,
      code: proposedCode,
      name: proposed.proposedName,
      category: guess.category,
      fits: guess.fits,
      skip: false,
      hint: costHint ? `New part. Same cost as last PO for ${costHint.code}` : "New part",
      ...proposed,
    };
  });
}
