export type PriceHit = {
  title: string;
  url: string;
  snippet: string;
  low: number | null;
  high: number | null;
};

export type PriceBenchmark = {
  low: number | null;
  high: number | null;
  source: string;
  hits: PriceHit[];
};

export type AdvisoryInput = {
  description: string;
  declaredPerKg: number | null;
  originalPerKg?: number | null;
  estimated?: boolean;
  benchmark: PriceBenchmark;
};

const CATEGORY: { test: RegExp; low: number; high: number; label: string }[] = [
  { test: /\brail\b.*\bsteel\b|\bsteel\b.*\brail\b|\brails?\b/i, low: 0.75, high: 0.95, label: "Rail steel" },
  { test: /\bpolyester\b.*\b(fibres?|fibers?)\b|\b(fibres?|fibers?)\b.*\bpolyester\b/i, low: 0.85, high: 1.25, label: "Polyester fibre" },
  { test: /\bsteel\b.*\b(coils?|rolls?)\b/i, low: 0.55, high: 0.85, label: "Steel coil" },
];

export function categoryBenchmark(description: string, hsCode: string): PriceBenchmark | null {
  const hit = CATEGORY.find((item) => item.test.test(description) || (item.label === "Rail steel" && hsCode.replace(/\D/g, "").startsWith("7302")));
  if (!hit) return null;
  return { low: hit.low, high: hit.high, source: "HS category reference", hits: [] };
}

export function percentileRange(values: number[]): { low: number; high: number } | null {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
  if (sorted.length < 3) return null;
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
  return { low: round(at(0.25), 4), high: round(at(0.75), 4) };
}

export function parseUsdPerKg(text: string): { low: number; high: number } | null {
  const found: number[] = [];
  const perKg = [...text.matchAll(/(?:USD|US\$|\$)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:\/|per\s*)\s*(kg|kilo|kilogram)/gi)];
  for (const match of perKg) found.push(Number(match[1]));
  const perTon = [...text.matchAll(/(?:USD|US\$|\$)\s*([0-9]{2,5}(?:\.[0-9]+)?)\s*(?:\/|per\s*)\s*(?:t|ton|tonne|mt)\b/gi)];
  for (const match of perTon) found.push(Number(match[1]) / 1000);
  const usable = found.filter((value) => value >= 0.05 && value <= 40);
  if (!usable.length) return null;
  return { low: Math.min(...usable), high: Math.max(...usable) };
}

export function mergeBenchmark(parts: Array<PriceBenchmark | null | undefined>): PriceBenchmark {
  const present = parts.filter((part): part is PriceBenchmark => Boolean(part && part.low != null && part.high != null));
  if (!present.length) return { low: null, high: null, source: "", hits: [] };
  const hits = present.flatMap((part) => part.hits);
  return {
    low: Math.min(...present.map((part) => part.low as number)),
    high: Math.max(...present.map((part) => part.high as number)),
    source: [...new Set(present.map((part) => part.source).filter(Boolean))].join(" & "),
    hits,
  };
}

export function undervaluationAdvisory(input: AdvisoryInput): string {
  const declared = input.declaredPerKg;
  if (declared == null || !(declared > 0) || input.benchmark.low == null) return "";
  const low = input.benchmark.low;
  const high = input.benchmark.high ?? low;
  const reduced = input.originalPerKg != null && input.originalPerKg > 0 && declared <= input.originalPerKg * 0.7;
  if (declared >= low * 0.8 && !reduced) return "";
  const product = input.description.trim() || "This product";
  const range = `$${fmt(low)}–$${fmt(high)}/kg`;
  const source = input.benchmark.source || "past records";
  const declaredText = `$${fmt(declared)}/kg`;
  if (input.estimated) {
    return `Heads up: ${product} typically prices around ${range} (${source}). Declared ${declaredText} is quite low — double-check if estimated without an invoice.`;
  }
  if (reduced && input.originalPerKg != null) {
    return `Heads up: ${product} was on the invoice at $${fmt(input.originalPerKg)}/kg and is declared at ${declaredText}. Similar goods usually sit around ${range} (${source}). Double-check the reduction.`;
  }
  return `This product is usually more expensive (${range}, ${source}); declared FOB/kg (${declaredText}) looks undervalued.`;
}

function fmt(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
