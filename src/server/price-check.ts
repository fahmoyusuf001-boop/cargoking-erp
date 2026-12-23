import { prisma } from "@/lib/prisma";
import { categoryBenchmark, mergeBenchmark, parseUsdPerKg, percentileRange, undervaluationAdvisory, type PriceBenchmark, type PriceHit } from "@/lib/price-advisory";

const CACHE_MS = 7 * 24 * 60 * 60 * 1000;

function queryKey(description: string, hsCode: string): string {
  return `${description.trim().toLowerCase()}|${hsCode.replace(/\D/g, "")}`.slice(0, 180);
}

async function historicalBenchmark(description: string, hsCode: string): Promise<PriceBenchmark | null> {
  const hs = hsCode.replace(/\D/g, "").slice(0, 6);
  const words = description.toLowerCase().split(/\s+/).filter((word) => word.length >= 4).slice(0, 3);
  const byHs = hs ? await prisma.previousValue.findMany({
    where: { valuesFlag: { not: "not_reliable" }, fobPerKgUsd: { gt: 0 }, hsCode: { startsWith: hs } },
    select: { fobPerKgUsd: true },
    take: 80,
  }) : [];
  const rows = byHs.length >= 3 ? byHs : await prisma.previousValue.findMany({
    where: {
      valuesFlag: { not: "not_reliable" },
      fobPerKgUsd: { gt: 0 },
      OR: words.map((word) => ({ description: { contains: word, mode: "insensitive" as const } })),
    },
    select: { fobPerKgUsd: true },
    take: 80,
  });
  const range = percentileRange(rows.map((row) => row.fobPerKgUsd || 0));
  if (!range) return null;
  return { ...range, source: "past records", hits: [] };
}

function hitsFromHtml(html: string): PriceHit[] {
  const hits: PriceHit[] = [];
  const blocks = [
    ...html.split(/<li class="b_algo"/i).slice(1, 8),
    ...html.split(/class="result__a"|class="result-link"/i).slice(1, 8),
  ];
  for (const block of blocks) {
    const href = block.match(/href="(https?:[^"]+)"/i)?.[1] || "";
    const text = block.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#\d+;/g, " ").replace(/\s+/g, " ").trim();
    const price = parseUsdPerKg(text);
    if (!text) continue;
    hits.push({ title: text.slice(0, 140), url: href, snippet: text.slice(0, 280), low: price?.low ?? null, high: price?.high ?? null });
  }
  return hits;
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    signal,
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36", accept: "text/html,application/json" },
  });
  if (!response.ok) return "";
  return response.text();
}

async function steelMarketHit(description: string, hsCode: string, signal: AbortSignal): Promise<PriceHit | null> {
  const steel = /\b(steel|rail|rebar|coil)\b/i.test(description) || hsCode.replace(/\D/g, "").startsWith("72") || hsCode.replace(/\D/g, "").startsWith("73");
  if (!steel) return null;
  const page = await fetchText("https://tradingeconomics.com/commodity/steel", signal);
  const cny = page.match(/Steel rose to ([0-9,]+(?:\.[0-9]+)?) CNY\/T/i) || page.match(/Steel (?:fell|decreased|increased) to ([0-9,]+(?:\.[0-9]+)?) CNY\/T/i);
  if (!cny) return null;
  const fxText = await fetchText("https://open.er-api.com/v6/latest/USD", signal);
  const cnyPerUsd = Number(JSON.parse(fxText || "{}")?.rates?.CNY);
  if (!(cnyPerUsd > 0)) return null;
  const usdPerKg = Math.round((Number(cny[1].replace(/,/g, "")) / cnyPerUsd / 1000) * 10000) / 10000;
  if (!(usdPerKg > 0)) return null;
  return {
    title: "Trading Economics steel market price",
    url: "https://tradingeconomics.com/commodity/steel",
    snippet: `Steel market price ${cny[1]} CNY/T, about USD ${usdPerKg}/kg at ${cnyPerUsd} CNY per USD.`,
    low: usdPerKg,
    high: usdPerKg,
  };
}

export async function lookupOnlinePrices(description: string, hsCode: string): Promise<PriceBenchmark | null> {
  const key = queryKey(description, hsCode);
  const cached = await prisma.priceLookupCache.findUnique({ where: { queryKey: key } });
  if (cached && Date.now() - cached.fetchedAt.getTime() < CACHE_MS) return cached.payload as PriceBenchmark;
  const query = `${description} price USD per kg OR per tonne`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const html = await fetchText(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, controller.signal);
    const hits = hitsFromHtml(html);
    const market = await steelMarketHit(description, hsCode, controller.signal);
    if (market) hits.unshift(market);
    const priced = hits.filter((hit) => hit.low != null && hit.high != null);
    if (!priced.length) return hits.length ? { low: null, high: null, source: "online", hits } : null;
    const benchmark: PriceBenchmark = {
      low: Math.min(...priced.map((hit) => hit.low as number)),
      high: Math.max(...priced.map((hit) => hit.high as number)),
      source: "online",
      hits: priced.slice(0, 4),
    };
    await prisma.priceLookupCache.upsert({
      where: { queryKey: key },
      create: { queryKey: key, payload: benchmark },
      update: { payload: benchmark, fetchedAt: new Date() },
    });
    return benchmark;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkDeclaredPrice(input: {
  description: string;
  hsCode: string;
  declaredPerKg: number | null;
  originalPerKg?: number | null;
  estimated?: boolean;
  online?: boolean;
}): Promise<{ advisory: string; benchmark: PriceBenchmark }> {
  const history = await historicalBenchmark(input.description, input.hsCode);
  const online = input.online === false ? null : await lookupOnlinePrices(input.description, input.hsCode);
  const category = categoryBenchmark(input.description, input.hsCode);
  const merged = mergeBenchmark([online, history, category]);
  const floors = [online, history, category].filter((part) => part?.low != null) as PriceBenchmark[];
  const benchmark: PriceBenchmark = floors.length ? {
    low: Math.max(...floors.map((part) => part.low as number)),
    high: Math.max(...floors.map((part) => part.high ?? part.low ?? 0)),
    source: merged.source,
    hits: (online?.hits || []).filter((hit) => hit.low != null && hit.url),
  } : merged;
  return {
    advisory: undervaluationAdvisory({
      description: input.description,
      declaredPerKg: input.declaredPerKg,
      originalPerKg: input.originalPerKg,
      estimated: input.estimated,
      benchmark,
    }),
    benchmark,
  };
}

export async function adviseComparison(id: string, online = true): Promise<void> {
  const row = await prisma.acdComparison.findUnique({ where: { id }, include: { lines: true } });
  if (!row) return;
  const notes: string[] = [];
  for (const line of row.lines) {
    const checked = await checkDeclaredPrice({
      description: line.description,
      hsCode: line.hsCode,
      declaredPerKg: line.acdFobPerKg,
      originalPerKg: line.originalFobPerKg,
      estimated: row.estimated,
      online,
    });
    if (checked.advisory) notes.push(checked.advisory);
    await prisma.acdComparisonLine.update({
      where: { id: line.id },
      data: {
        advisory: checked.advisory,
        benchmarkLow: checked.benchmark.low,
        benchmarkHigh: checked.benchmark.high,
        benchmarkSource: checked.benchmark.source,
        priceLinks: checked.benchmark.hits.filter((hit) => hit.url).slice(0, 3).map((hit) => `${hit.title} ${hit.url}`).join(" | "),
      },
    });
  }
  await prisma.acdComparison.update({
    where: { id },
    data: {
      advisory: notes[0] || "",
      steep: row.steep || notes.length > 0,
      flagReason: notes.length ? (row.estimated ? "No invoice / estimated" : row.flagReason || "Looks undervalued") : row.flagReason,
    },
  });
}
