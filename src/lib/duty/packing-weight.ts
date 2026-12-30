/** Parse packing-list weight cells, including per-carton NW/GW strings such as 8.7/9.5KG. */

export type ParsedWeight = {
  nw: number | null;
  gw: number | null;
  perCarton: boolean;
};

const NW_GW = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(?:kgs?|公斤)?\s*$/i;
const PLAIN = /^\s*(-?\d+(?:\.\d+)?)\s*(?:kgs?|公斤)?\s*$/i;

export function parseNwGw(value: unknown): ParsedWeight | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return { nw: null, gw: value, perCarton: false };
  const text = String(value).replace(/\u3000/g, " ").replace(/,/g, "").trim();
  if (!text) return null;
  const pair = text.match(NW_GW);
  if (pair) {
    const first = Number(pair[1]);
    const second = Number(pair[2]);
    if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
    const gw = Math.max(first, second);
    const nw = Math.min(first, second);
    return { nw, gw, perCarton: true };
  }
  const plain = text.match(PLAIN);
  if (plain) {
    const n = Number(plain[1]);
    return Number.isFinite(n) ? { nw: null, gw: n, perCarton: false } : null;
  }
  return null;
}

export function lineGrossKg(value: unknown, ctns: number): { kg: number; nw: number } {
  const parsed = parseNwGw(value);
  if (!parsed || parsed.gw == null) return { kg: 0, nw: 0 };
  if (parsed.perCarton && ctns > 0) {
    return { kg: parsed.gw * ctns, nw: (parsed.nw || 0) * ctns };
  }
  return { kg: parsed.gw, nw: parsed.nw || 0 };
}

export function parseSizeCbm(size: unknown, ctns: number): number {
  const text = String(size ?? "").replace(/\u3000/g, " ").trim();
  const match = text.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
  if (!match || !(ctns > 0)) return 0;
  const dims = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (dims.some((n) => !Number.isFinite(n) || n <= 0)) return 0;
  const metres = dims.map((n) => (n > 10 ? n / 100 : n));
  return metres[0] * metres[1] * metres[2] * ctns;
}
