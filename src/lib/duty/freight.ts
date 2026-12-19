/** Container text such as "2x40" or "1x20+2x40" and the expected freight. The typed freight is never changed. */

export const DEFAULT_FREIGHT_RATES = { "40": 3000, "20": 2000 };

const PART = /(\d+)\s*[x×*]\s*(\d{2})\s*(?:'|ft|feet|hc|hq|gp|dv|st|ot|fr|rf)?/gi;

export function parseContainers(text: string): [number, string][] {
  const parts: [number, string][] = [];
  for (const match of String(text || "").matchAll(PART)) {
    const count = Number(match[1]);
    if (count > 0) parts.push([count, match[2]]);
  }
  return parts;
}

export function expectedFreight(parts: [number, string][], rates: Record<string, number> = DEFAULT_FREIGHT_RATES): number | null {
  if (!parts.length) return null;
  if (parts.some(([, size]) => rates[size] == null)) return null;
  return parts.reduce((sum, [count, size]) => sum + count * rates[size], 0);
}

export function freightWarning(containers: string, freight: number | null): string | null {
  if (freight == null || Number.isNaN(freight)) return "Enter the freight before calculating. Nothing is calculated until freight is typed.";
  const parts = parseContainers(containers);
  const expected = expectedFreight(parts);
  if (expected == null) return null;
  if (Math.abs(freight - expected) > 0.5) {
    const bits = parts.map(([count, size]) => `${count} × ${DEFAULT_FREIGHT_RATES[size as "20" | "40"]?.toLocaleString("en-US") || "?"}`).join(" + ");
    return `Freight USD ${freight.toLocaleString("en-US")} entered but ${parts.map(([count, size]) => `${count}x${size}`).join(" + ")} expects USD ${expected.toLocaleString("en-US")} (${bits}). Confirm. The typed freight is not changed.`;
  }
  return null;
}
