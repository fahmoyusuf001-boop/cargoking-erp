/** Evaluate simple packing-list Excel formulas when the workbook has no cached result. */

type Grid = unknown[][];

function colIndex(letters: string) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function cellRef(ref: string) {
  const match = ref.replace(/\$/g, "").match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return null;
  return { r: Number(match[2]) - 1, c: colIndex(match[1]) };
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value == null || value === "") return null;
  if (typeof value === "object") {
    const item = value as { result?: unknown };
    if (item.result != null) return asNumber(item.result);
  }
  const text = String(value).replace(/,/g, "").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function formulaOf(value: unknown): string | null {
  if (typeof value === "string" && value.trim().startsWith("=")) return value.trim();
  if (value && typeof value === "object") {
    const item = value as { formula?: unknown };
    if (typeof item.formula === "string") return item.formula.startsWith("=") ? item.formula : `=${item.formula}`;
  }
  return null;
}

function parseExpr(tokens: string[], start: number): { value: number; next: number } | null {
  const first = parseTerm(tokens, start);
  if (!first) return null;
  let value = first.value;
  let i = first.next;
  while (tokens[i] === "+" || tokens[i] === "-") {
    const op = tokens[i];
    const right = parseTerm(tokens, i + 1);
    if (!right) return null;
    value = op === "+" ? value + right.value : value - right.value;
    i = right.next;
  }
  return { value, next: i };
}

function parseTerm(tokens: string[], start: number): { value: number; next: number } | null {
  const first = parseFactor(tokens, start);
  if (!first) return null;
  let value = first.value;
  let i = first.next;
  while (tokens[i] === "*" || tokens[i] === "/") {
    const op = tokens[i];
    const right = parseFactor(tokens, i + 1);
    if (!right) return null;
    if (op === "/" && right.value === 0) return null;
    value = op === "*" ? value * right.value : value / right.value;
    i = right.next;
  }
  return { value, next: i };
}

function parseFactor(tokens: string[], start: number): { value: number; next: number } | null {
  const token = tokens[start];
  if (token == null) return null;
  if (token === "(") {
    const inner = parseExpr(tokens, start + 1);
    if (!inner || tokens[inner.next] !== ")") return null;
    return { value: inner.value, next: inner.next + 1 };
  }
  if (token === "-") {
    const inner = parseFactor(tokens, start + 1);
    return inner ? { value: -inner.value, next: inner.next } : null;
  }
  const n = Number(token);
  if (Number.isFinite(n) && /^-?\d+(?:\.\d+)?$/.test(token)) return { value: n, next: start + 1 };
  return null;
}

function tokenize(expr: string) {
  return expr.match(/\d+(?:\.\d+)?|[()+\-*/]/g) || [];
}

export function evaluateFormula(formula: string, grid: Grid, seen = new Set<string>()): number | null {
  const expr = formula.replace(/^=/, "").trim();
  if (!expr) return null;
  const sum = expr.match(/^SUM\(([A-Za-z$]+\d+):([A-Za-z$]+\d+)\)$/i);
  if (sum) {
    const a = cellRef(sum[1]);
    const b = cellRef(sum[2]);
    if (!a || !b) return null;
    let total = 0;
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
      for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) {
        const n = valueAt(grid, r, c, seen);
        if (n != null) total += n;
      }
    }
    return total;
  }
  const replaced = expr.replace(/\$?[A-Za-z]+\$?\d+/g, (ref) => {
    const parsed = cellRef(ref);
    if (!parsed) return "NaN";
    const n = valueAt(grid, parsed.r, parsed.c, seen);
    return n == null ? "NaN" : String(n);
  });
  if (/NaN/.test(replaced)) return null;
  const tokens = tokenize(replaced);
  const parsed = parseExpr(tokens, 0);
  return parsed && parsed.next === tokens.length ? parsed.value : asNumber(replaced);
}

function valueAt(grid: Grid, r: number, c: number, seen: Set<string>): number | null {
  const key = `${r}:${c}`;
  if (seen.has(key)) return null;
  const raw = grid[r]?.[c];
  const formula = formulaOf(raw);
  if (formula) {
    seen.add(key);
    const n = evaluateFormula(formula, grid, seen);
    seen.delete(key);
    return n;
  }
  return asNumber(raw);
}

export function resolveSheetFormulas(rows: unknown[][]): unknown[][] {
  const source = rows.map((row) => (Array.isArray(row) ? row.slice() : []));
  return source.map((row, r) => row.map((raw, c) => {
    const formula = formulaOf(raw);
    if (!formula) return raw;
    const cached = raw && typeof raw === "object" ? asNumber((raw as { result?: unknown }).result) : null;
    const computed = cached != null ? cached : evaluateFormula(formula, source);
    return computed != null ? computed : raw;
  }));
}
