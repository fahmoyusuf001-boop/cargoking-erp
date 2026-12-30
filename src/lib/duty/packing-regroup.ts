/** AI-assisted packing-list regrouping. Quantities stay locked to the sheet; AI may only refine grouping, names and HS hints. */

import ExcelJS from "exceljs";
import { detectAiProvider } from "./ai-plan";
import { englishGoodsName, hsForChineseGoods, looksLikeChineseHeader, moneyAmount, ZH_CBM, ZH_CTNS, ZH_DESC, ZH_FOB, ZH_QTY, ZH_SPEC, ZH_TT_CBM, ZH_TT_KG, ZH_UNIT_KG } from "./packing-zh";
import { isSummaryFooterRow } from "./summary-row";
import { invoiceCurrencyInfo, usdFobForPastValue, type InvoiceCurrencyInfo } from "./invoice-currency";
import { lineGrossKg, parseNwGw, parseSizeCbm } from "./packing-weight";
import { resolveSheetFormulas } from "./sheet-formula";
import {
  ACD_LINE_CAP,
  annotateAcdLines,
  canProceedAcd,
  consolidateForAcd,
  consolidationNote,
  pendingScannerRemoval,
  scannerPushback,
  scannerRemovalTarget,
  lineIsScannerSensitive,
  userConfirmedRemoval,
  dedupeAdvisoryNotes,
  type PreviousValueHint,
} from "./packing-acd-rules";
import {
  applyCompactFoldPlan,
  claimedListChange,
  explainKeepSelection,
  extractDiscussLines,
  formatFoldPreview,
  parseFoldPlan,
  parsePendingPlan,
  parseTargetLineCount,
  pickKeepIndexes,
  proposeFoldPlan,
  userConfirmedPlan,
  wantsApplyTrim,
  wantsDropTotals,
  wantsTrimOrFold,
  type ItemToRemove,
  type PendingAction,
  type PendingFoldPlan,
} from "./packing-fold";

function lineIsNeeded(line: RegroupLine) {
  return lineIsScannerSensitive(line);
}

export { ACD_LINE_CAP };

export const REGROUP_KEY_MISSING_NOTICE =
  "An AI API key is not configured yet. Add OPENAI_API_KEY, XAI_API_KEY or ANTHROPIC_API_KEY on Render. The built-in regrouper still cleaned this packing list.";

export type SheetGrid = { name: string; rows: unknown[][] };

export type RegroupLine = {
  id: string;
  desc: string;
  descCn: string;
  hs: string;
  hsHint: string;
  ctns: number;
  qty: number;
  cbm: number;
  kg: number;
  fob: number;
  members: string[];
  unnamedCartons: number;
  sourceRows: number[];
  scannerSensitive?: boolean;
  valueNote?: string;
  dutyRate?: number;
  excRate?: number;
};

export type RegroupTotals = { ctns: number; cbm: number; kg: number; fob: number; lines: number };

export type RegroupHighlights = {
  biggestCbm: { index: number; desc: string; cbm: number } | null;
  biggestWeight: { index: number; desc: string; kg: number } | null;
};

export type SheetSummary = {
  name: string;
  rowCount: number;
  headerRepeats: number;
  hasRefErrors: boolean;
  missingFob: boolean;
  printedTotals: { ctns: number | null; cbm: number | null; kg: number | null } | null;
  previewRows: string[][];
};

export type ChatTurn = { role: "user" | "assistant"; text: string };

export type RegroupResult = {
  source: "ai" | "fallback" | "no-key";
  notice: string;
  provider: string | null;
  file: string;
  messy: boolean;
  shouldPreview: boolean;
  reasons: string[];
  sheets: SheetSummary[];
  lines: RegroupLine[];
  totals: RegroupTotals;
  highlights: RegroupHighlights;
  printedTotals: { ctns: number | null; cbm: number | null; kg: number | null } | null;
  notes: string[];
  summary: string;
  rawLineCount: number;
  acdLineCount: number;
  consolidationNote: string;
  canProceed: boolean;
  maxAcdLines: number;
  originalLines: RegroupLine[];
  previousValues: PreviousValueHint[];
  currency: InvoiceCurrencyInfo;
  nwKg: number;
};

export type DiscussResult = RegroupResult & {
  reply: string;
  changed: boolean;
  pendingRemoval: string;
  pendingPlan: PendingFoldPlan<RegroupLine> | null;
  itemsToRemove: ItemToRemove[];
  pendingAction: PendingAction | null;
  fallbackReason: string;
};

export type { PendingFoldPlan, ItemToRemove, PendingAction };

type ColMap = {
  descEn?: number;
  descCn?: number;
  spec?: number;
  hs?: number;
  ctns?: number;
  qty?: number;
  cbm?: number;
  ttCbm?: number;
  kg?: number;
  ttKg?: number;
  fob?: number;
  price?: number;
  size?: number;
};

type ItemRow = {
  row: number;
  desc: string;
  descCn: string;
  hs: string;
  ctns: number;
  qty: number;
  cbm: number;
  kg: number;
  nw: number;
  fob: number;
  unnamed: boolean;
  sourceRows: number[];
};

type Block = {
  items: ItemRow[];
  subtotal: { ctns: number; cbm: number; kg: number } | null;
};

const CJK = /[\u4e00-\u9fff]/;
const HEADER_HINT = /chinese|description|desc|品名|货物|材料名称|商品名称|货物名称|规格|型号|箱数|件数|包数|总重量|毛重|总毛重|件重量|单重|总体积|体积|方数|金额|总价|货值|数量|ctns?|carton|箱|cbm|ttcbm|kg|ttkg|qty|quantity|gross|weight|fob|amount|hs|price|rmb|cny|nw\/gw/i;
const FOB_HINT = /fob|amount|total\s*price|总价|金额|货值|usd|rmb|cny|value/i;
const TOTAL_WORD = /\b(total|grand|合计|总计|小计|sub-?total)\b|合计|总计|小计/i;
export const PACKING_AI_FETCH_TIMEOUT_MS = 25_000;
export const PACKING_AI_ROUTE_BUDGET_MS = 55_000;
export const PACKING_AI_MAX_TOKENS = 3000;
const REF_ERR = /^#(?:REF|VALUE|N\/A|DIV\/0|NAME|NULL|NUM)!?$/i;

const HS_HINTS: { test: RegExp; hs: string; hint: string }[] = [
  { test: /rebar|钢筋|stirrup|bender|cutter/i, hs: "84622900", hint: "HS 8462 — metal bending / cutting machines" },
  { test: /woodworking|carving|木工|雕刻/i, hs: "84659200", hint: "HS 8465 — woodworking machines" },
  { test: /filling\s*machine|fuel\s*dispens|加油机|加油/i, hs: "84131100", hint: "HS 8413.11 — fuel / lubricant dispensers" },
  { test: /cutting\s*wheels?|grinding\s*wheels?|砂轮/i, hs: "68042200", hint: "HS 6804 — millstones and grinding wheels" },
  { test: /steel\s*machin|machine|machinery|设备|机器/i, hs: "84798900", hint: "HS 8479 — machines with individual functions" },
  { test: /ceramic\s*tiles?|瓷砖/i, hs: "69072100", hint: "HS 6907 — ceramic tiles" },
  { test: /steel\s*security\s*doors?|钢质入户门|入户门/i, hs: "73083000", hint: "HS 7308 — steel doors" },
];

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object") {
    const item = value as { result?: unknown; text?: unknown; richText?: { text?: string }[]; formula?: unknown; error?: unknown };
    if (item.error != null) return String(item.error).trim();
    if (item.result != null) return cellText(item.result);
    if (typeof item.text === "string") return item.text.trim();
    if (Array.isArray(item.richText)) return item.richText.map((part) => part.text || "").join("").trim();
  }
  return String(value).replace(/\u3000/g, " ").trim();
}

function cellNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object") {
    const item = value as { result?: unknown; error?: unknown };
    if (item.error != null) return null;
    if (item.result != null) return cellNumber(item.result);
  }
  const text = cellText(value).replace(/,/g, "").replace(/，/g, "");
  if (!text || REF_ERR.test(text)) return null;
  const match = text.match(/^-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function nearly(a: number, b: number, tol = 0.05) {
  return Math.abs(a - b) <= Math.max(tol, 0.01 * Math.max(Math.abs(a), Math.abs(b)));
}

export function totalsOf(lines: RegroupLine[]): RegroupTotals {
  return {
    ctns: round3(lines.reduce((sum, line) => sum + (Number(line.ctns) || 0), 0)),
    cbm: round3(lines.reduce((sum, line) => sum + (Number(line.cbm) || 0), 0)),
    kg: round3(lines.reduce((sum, line) => sum + (Number(line.kg) || 0), 0)),
    fob: round2(lines.reduce((sum, line) => sum + (Number(line.fob) || 0), 0)),
    lines: lines.length,
  };
}

function snapPrintedTotals(totals: RegroupTotals, printed: { ctns: number | null; cbm: number | null; kg: number | null } | null): RegroupTotals {
  if (!printed) return totals;
  return {
    ...totals,
    ctns: printed.ctns != null && nearly(totals.ctns, printed.ctns, 0.01) ? printed.ctns : totals.ctns,
    cbm: printed.cbm != null && nearly(totals.cbm, printed.cbm, 0.05) ? round3(printed.cbm) : totals.cbm,
    kg: printed.kg != null && nearly(totals.kg, printed.kg, 1) ? printed.kg : totals.kg,
  };
}

export function highlightsOf(lines: RegroupLine[]): RegroupHighlights {
  if (!lines.length) return { biggestCbm: null, biggestWeight: null };
  let cbmIndex = 0;
  let kgIndex = 0;
  for (let i = 1; i < lines.length; i++) {
    if ((lines[i].cbm || 0) > (lines[cbmIndex].cbm || 0)) cbmIndex = i;
    if ((lines[i].kg || 0) > (lines[kgIndex].kg || 0)) kgIndex = i;
  }
  return {
    biggestCbm: { index: cbmIndex, desc: lines[cbmIndex].desc, cbm: lines[cbmIndex].cbm },
    biggestWeight: { index: kgIndex, desc: lines[kgIndex].desc, kg: lines[kgIndex].kg },
  };
}

function hsFor(desc: string, descCn: string) {
  const text = `${desc} ${descCn}`;
  return HS_HINTS.find((item) => item.test.test(text)) || null;
}

function decorate(line: Omit<RegroupLine, "hsHint" | "id"> & { id?: string }, index: number): RegroupLine {
  const hint = hsFor(line.desc, line.descCn);
  return {
    id: line.id || `g${index + 1}`,
    desc: line.desc,
    descCn: line.descCn,
    hs: line.hs || hint?.hs || "",
    hsHint: hint?.hint || (line.hs ? `HS ${line.hs}` : ""),
    ctns: round3(line.ctns || 0),
    qty: round3(line.qty || line.ctns || 0),
    cbm: round3(line.cbm || 0),
    kg: round3(line.kg || 0),
    fob: round2(line.fob || 0),
    members: line.members || [],
    unnamedCartons: line.unnamedCartons || 0,
    sourceRows: line.sourceRows || [],
    scannerSensitive: line.scannerSensitive,
    valueNote: line.valueNote ? dedupeAdvisoryNotes(line.valueNote) : line.valueNote,
    dutyRate: line.dutyRate,
    excRate: line.excRate,
  };
}

function isBlankRow(row: unknown[]) {
  return row.every((cell) => {
    const text = cellText(cell);
    return !text || REF_ERR.test(text);
  });
}

function rowHasRef(row: unknown[]) {
  return row.some((cell) => REF_ERR.test(cellText(cell)));
}

function looksLikeHeader(row: unknown[]) {
  const texts = row.map(cellText).filter(Boolean);
  if (texts.length < 3) return false;
  if (texts.some((text) => cellNumber(text) != null && !HEADER_HINT.test(text) && !looksLikeChineseHeader(text))) return false;
  const hits = texts.filter((text) => HEADER_HINT.test(text) || looksLikeChineseHeader(text)).length;
  return hits >= 3;
}

function mapColumns(row: unknown[]): ColMap {
  const cols: ColMap = {};
  row.forEach((cell, index) => {
    const raw = cellText(cell);
    const text = raw.toLowerCase();
    if (!text) return;
    if (/tt\s*cbm|total\s*cbm/.test(text) || ZH_TT_CBM.test(raw)) cols.ttCbm = index;
    else if (/tt\s*kg|total\s*(kg|weight|gw)/.test(text) || ZH_TT_KG.test(raw)) cols.ttKg = index;
    else if ((/^cbm$|volume|m3|m³/.test(text) || ZH_CBM.test(raw)) && cols.cbm == null) cols.cbm = index;
    else if (/^(kg|kgs|gw|gross|weight|wt)\b/.test(text) || /nw\s*\/\s*gw|n\.?w\.?\s*\/\s*g\.?w/.test(text) || text === "重量" || ZH_UNIT_KG.test(raw)) cols.kg = index;
    else if ((/ctns?|carton|packages?/.test(text) || ZH_CTNS.test(raw)) && cols.ctns == null) cols.ctns = index;
    else if ((/^size$|尺寸|规格尺寸|meas/.test(text) || /l\s*[x×*]\s*w/.test(text)) && cols.size == null) cols.size = index;
    else if (/tt\s*qty|total\s*qty/.test(text)) { /* skip running qty */ }
    else if ((/qty|quantity/.test(text) || (ZH_QTY.test(raw) && !/包装/.test(raw))) && cols.qty == null) cols.qty = index;
    else if (ZH_SPEC.test(raw) && cols.spec == null) cols.spec = index;
    else if ((/chinese|中文/.test(text) || ZH_DESC.test(raw)) && cols.descCn == null) cols.descCn = index;
    else if (/description|english|goods|item\s*name/.test(text) && cols.descEn == null) cols.descEn = index;
    else if (/hs|h\.s/.test(text) && cols.hs == null) cols.hs = index;
    else if ((/unit\s*price|单价|^price/.test(text) || /price\s*-{0,2}\s*(rmb|cny|usd)/.test(text)) && cols.price == null) cols.price = index;
    else if ((FOB_HINT.test(text) || ZH_FOB.test(raw)) && !/单价|unit\s*price|^price/.test(text) && cols.fob == null) cols.fob = index;
  });
  if (cols.descEn == null && cols.descCn != null) cols.descEn = cols.descCn;
  if (cols.descCn == null && cols.descEn != null) cols.descCn = cols.descEn;
  return cols;
}

function pick(row: unknown[], index: number | undefined) {
  return index == null ? null : row[index];
}

function lineCbm(row: unknown[], cols: ColMap) {
  const total = cellNumber(pick(row, cols.ttCbm));
  const unit = cellNumber(pick(row, cols.cbm));
  if (total != null) return total;
  if (unit) return unit;
  const ctns = cellNumber(pick(row, cols.ctns)) || 0;
  return parseSizeCbm(pick(row, cols.size), ctns);
}

function lineKg(row: unknown[], cols: ColMap) {
  const total = cellNumber(pick(row, cols.ttKg));
  const raw = pick(row, cols.kg);
  const parsed = parseNwGw(raw);
  const unit = parsed?.gw ?? cellNumber(raw);
  const ctns = cellNumber(pick(row, cols.ctns));
  if (parsed?.perCarton && ctns && ctns > 0) return lineGrossKg(raw, ctns).kg;
  if (total != null) return total;
  if (unit == null) return null;
  if (cols.ttKg != null && cols.kg != null && ctns && ctns > 0) return unit * ctns;
  return unit;
}

function lineNw(row: unknown[], cols: ColMap) {
  const ctns = cellNumber(pick(row, cols.ctns)) || 0;
  return lineGrossKg(pick(row, cols.kg), ctns).nw;
}

function lineFob(row: unknown[], cols: ColMap) {
  const amount = moneyAmount(pick(row, cols.fob));
  if (amount) return amount;
  const price = moneyAmount(pick(row, cols.price));
  const qty = cellNumber(pick(row, cols.qty)) || 0;
  if (price && qty) return price * qty;
  return amount || 0;
}

function hasPackedQty(ctns: number, cbm: number, kg: number) {
  return Boolean(ctns || cbm || kg);
}

function appendSharedName(item: ItemRow, desc: string, descCn: string) {
  const names = [...item.desc.split(/\s*,\s*/), desc].map((part) => part.trim()).filter(Boolean);
  const unique = [...new Set(names)];
  item.desc = unique.join(", ");
  const chinese = [...item.descCn.split(/[，,]\s*/), descCn].map((part) => part.trim()).filter(Boolean);
  item.descCn = [...new Set(chinese)].join("，");
}

function numbersOnRow(row: unknown[]) {
  return row.map(cellNumber).filter((n): n is number => n != null);
}

function isSubtotalRow(row: unknown[], cols: ColMap, block: Block) {
  const desc = cellText(pick(row, cols.descEn)) || cellText(pick(row, cols.descCn));
  if (desc && !TOTAL_WORD.test(desc)) return false;
  const nums = numbersOnRow(row);
  if (!nums.length || !block.items.length) return false;
  const ctns = cellNumber(pick(row, cols.ctns)) ?? 0;
  const cbm = cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm)) ?? 0;
  const kg = cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg)) ?? 0;
  const sumCtns = block.items.reduce((sum, item) => sum + item.ctns, 0);
  const sumCbm = block.items.reduce((sum, item) => sum + item.cbm, 0);
  const sumKg = block.items.reduce((sum, item) => sum + item.kg, 0);
  if (ctns && nearly(ctns, sumCtns, 0.01)) return true;
  if (cbm && nearly(cbm, sumCbm, 0.05)) return true;
  if (kg && (nearly(kg, sumKg, 1) || (block.items.filter((item) => item.kg > 0).length <= 1 && block.items.some((item) => nearly(item.kg, kg, 1))))) return true;
  // An unnamed carton has its own CTNS/CBM and must not be mistaken for a subtotal.
  if (!desc && ((ctns && !nearly(ctns, sumCtns, 0.01)) || (cbm && !nearly(cbm, sumCbm, 0.05)))) return false;
  return !desc && nums.length >= 1 && Boolean((ctns && nearly(ctns, sumCtns, 0.01)) || (cbm && nearly(cbm, sumCbm, 0.05)) || (kg && nearly(kg, sumKg || kg, 1)));
}

function isGrandTotalRow(row: unknown[], cols: ColMap, blocks: Block[], printedGuess: { ctns: number; cbm: number; kg: number }) {
  const desc = cellText(pick(row, cols.descEn)) || cellText(pick(row, cols.descCn));
  if (desc && !TOTAL_WORD.test(desc)) return false;
  const ctns = cellNumber(pick(row, cols.ctns));
  const cbm = cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm));
  const kg = cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg));
  if (ctns != null && nearly(ctns, printedGuess.ctns, 0.01) && printedGuess.ctns > 0) return true;
  if (cbm != null && nearly(cbm, printedGuess.cbm, 0.05) && printedGuess.cbm > 0) return true;
  if (kg != null && nearly(kg, printedGuess.kg, 1) && printedGuess.kg > 0) return true;
  return Boolean(!desc && blocks.length && (ctns || cbm || kg) && TOTAL_WORD.test(row.map(cellText).join(" ")));
}

function relatedFamily(items: ItemRow[]) {
  const named = items.filter((item) => !item.unnamed);
  if (named.length <= 1) return true;
  const blob = named.map((item) => `${item.desc} ${item.descCn}`).join(" ").toLowerCase();
  if (/rebar|钢筋/.test(blob) && named.every((item) => /rebar|钢筋|bender|cutter|stirrup|unnamed/i.test(`${item.desc} ${item.descCn}`))) return true;
  const tokens = named.map((item) => item.desc.toLowerCase().split(/\s+/).filter((word) => word.length > 3));
  const shared = tokens[0].filter((word) => tokens.every((list) => list.includes(word)));
  return shared.length > 0;
}

function groupDescription(items: ItemRow[]) {
  const named = items.filter((item) => !item.unnamed);
  const unnamed = items.filter((item) => item.unnamed).reduce((sum, item) => sum + (item.ctns || 1), 0);
  const names = named.map((item) => item.desc.trim()).filter(Boolean);
  const unique = [...new Set(names)];
  let desc = unique.map((name) => name.replace(/^\s+|\s+$/g, "")).join(", ") || "Unnamed carton";
  if (desc) desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  if (unnamed) desc += ` (+ ${unnamed} unnamed carton${unnamed === 1 ? "" : "s"})`;
  const descCn = [...new Set(named.map((item) => item.descCn.trim()).filter(Boolean))].join("，");
  return { desc, descCn, unnamedCartons: unnamed, members: unique };
}

function blockTotals(block: Block) {
  const ctns = block.items.reduce((sum, item) => sum + item.ctns, 0);
  const cbm = block.items.reduce((sum, item) => sum + item.cbm, 0);
  const kgFromItems = block.items.reduce((sum, item) => sum + item.kg, 0);
  const kgOnce = block.items.find((item) => item.kg > 0)?.kg || 0;
  const kg = kgFromItems > 0 && block.items.filter((item) => item.kg > 0).length === 1 ? kgOnce : kgFromItems;
  if (block.subtotal) {
    return {
      ctns: block.subtotal.ctns || ctns,
      cbm: block.subtotal.cbm || cbm,
      kg: block.subtotal.kg || kg,
    };
  }
  return { ctns, cbm, kg };
}

function parseSheet(grid: SheetGrid) {
  const rows = grid.rows;
  let cols: ColMap = {};
  let headerRepeats = 0;
  let missingFob = true;
  let hasRefErrors = false;
  const blocks: Block[] = [];
  let current: Block = { items: [], subtotal: null };
  let printedTotals: { ctns: number | null; cbm: number | null; kg: number | null } | null = null;
  const previewRows: string[][] = [];

  const closeBlock = () => {
    if (current.items.length) blocks.push(current);
    current = { items: [], subtotal: null };
  };

  const running = () => {
    const closed = blocks.reduce(
      (acc, block) => {
        const tot = blockTotals(block);
        acc.ctns += tot.ctns;
        acc.cbm += tot.cbm;
        acc.kg += tot.kg;
        return acc;
      },
      { ctns: 0, cbm: 0, kg: 0 },
    );
    if (current.items.length) {
      const tot = blockTotals(current);
      closed.ctns += tot.ctns;
      closed.cbm += tot.cbm;
      closed.kg += tot.kg;
    }
    return closed;
  };

  rows.forEach((raw, index) => {
    const row = Array.isArray(raw) ? raw : [];
    if (previewRows.length < 40 && row.some((cell) => cellText(cell))) {
      previewRows.push(row.map((cell) => cellText(cell)).slice(0, 12));
    }
    if (rowHasRef(row)) hasRefErrors = true;
    if (isBlankRow(row)) return;
    if (looksLikeHeader(row)) {
      closeBlock();
      cols = mapColumns(row);
      headerRepeats += 1;
      if (cols.fob != null) missingFob = false;
      return;
    }
    if (!headerRepeats) return;
    const footerDesc = cellText(pick(row, cols.descEn)) || cellText(pick(row, cols.descCn));
    const footerHs = cellText(pick(row, cols.hs));
    if (isSummaryFooterRow(footerDesc, footerHs) || (!footerDesc && isSummaryFooterRow(row.map(cellText).join(" "), footerHs))) return;
    if (TOTAL_WORD.test(row.map(cellText).join(" ")) && (!footerDesc || TOTAL_WORD.test(footerDesc))) {
      printedTotals = {
        ctns: cellNumber(pick(row, cols.ctns)),
        cbm: cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm)),
        kg: cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg)),
      };
      closeBlock();
      return;
    }
    if (isGrandTotalRow(row, cols, blocks.concat(current.items.length ? [current] : []), running()) && !current.items.length) {
      printedTotals = {
        ctns: cellNumber(pick(row, cols.ctns)),
        cbm: cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm)),
        kg: cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg)),
      };
      return;
    }
    if (isSubtotalRow(row, cols, current)) {
      current.subtotal = {
        ctns: cellNumber(pick(row, cols.ctns)) || 0,
        cbm: cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm)) ?? 0,
        kg: cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg)) ?? 0,
      };
      closeBlock();
      return;
    }
    const spec = cellText(pick(row, cols.spec));
    let descEn = cellText(pick(row, cols.descEn));
    let descCn = cellText(pick(row, cols.descCn));
    const last = current.items[current.items.length - 1];
    const ctnsRaw = cellNumber(pick(row, cols.ctns));
    const ctns = ctnsRaw || 0;
    const qty = cellNumber(pick(row, cols.qty)) || ctns;
    const cbm = lineCbm(row, cols);
    const kg = lineKg(row, cols) || 0;
    const nw = lineNw(row, cols);
    const fob = lineFob(row, cols);
    const hs = cellText(pick(row, cols.hs)).replace(/\D/g, "");
    // Continuation cartons such as 毛巾架 row 79 keep their own kg/CBM but inherit the name above.
    // Unnamed AYG cartons have CBM and no kg, so they stay unnamed.
    if (!descEn && !descCn && last && kg > 0 && (ctns || cbm)) {
      descEn = last.desc;
      descCn = last.descCn;
    }
    const desc = descEn || descCn;
    if (!desc && !ctns && !cbm && !kg) return;
    if (!desc && current.items.length && (ctns || cbm || kg) && !cbm && !kg) return;
    const packed = hasPackedQty(ctns, cbm, kg);
    if (desc && !packed && last) {
      const extraEn = englishGoodsName(descEn || descCn, descCn);
      appendSharedName(last, extraEn || desc, descCn || desc);
      last.sourceRows.push(index + 1);
      last.fob += fob;
      last.qty += qty;
      return;
    }
    if (!packed && desc) return;
    const english = englishGoodsName(descEn || descCn, descCn || descEn);
    const chinese = CJK.test(descCn || descEn) ? (descCn || descEn) : (descCn && descCn !== descEn ? descCn : "");
    const named = spec && english && !english.includes(spec) ? english : english || desc;
    current.items.push({
      row: index + 1,
      desc: named,
      descCn: chinese,
      hs: hs || hsForChineseGoods(descEn || descCn, descCn),
      ctns: ctns || (desc && packed ? 1 : 0),
      qty,
      cbm,
      kg,
      nw,
      fob,
      unnamed: !desc,
      sourceRows: [index + 1],
    });
  });
  closeBlock();

  if (!printedTotals) {
    const guess = running();
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i] || [];
      if (isBlankRow(row) || looksLikeHeader(row) || rowHasRef(row)) continue;
      if (isGrandTotalRow(row, cols, blocks, guess)) {
        printedTotals = {
          ctns: cellNumber(pick(row, cols.ctns)),
          cbm: cellNumber(pick(row, cols.ttCbm)) ?? cellNumber(pick(row, cols.cbm)),
          kg: cellNumber(pick(row, cols.ttKg)) ?? cellNumber(pick(row, cols.kg)),
        };
      }
      break;
    }
  }

  const nwKg = blocks.reduce((sum, block) => sum + block.items.reduce((inner, item) => inner + (item.nw || 0), 0), 0);
  return { blocks, headerRepeats, missingFob, hasRefErrors, printedTotals, previewRows, cols, nwKg };
}

function linesFromBlocks(blocks: Block[]): RegroupLine[] {
  const lines: RegroupLine[] = [];
  for (const block of blocks) {
    if (!block.items.length) continue;
    const totals = blockTotals(block);
    const merge = relatedFamily(block.items) && (block.items.length > 1 || block.items.some((item) => item.unnamed));
    if (merge) {
      const named = groupDescription(block.items);
      const fob = block.items.reduce((sum, item) => sum + item.fob, 0);
      const hs = block.items.find((item) => item.hs)?.hs || "";
      lines.push(decorate({
        desc: named.desc,
        descCn: named.descCn,
        hs,
        ctns: totals.ctns,
        qty: totals.ctns,
        cbm: totals.cbm,
        kg: totals.kg,
        fob,
        members: named.members,
        unnamedCartons: named.unnamedCartons,
        sourceRows: block.items.flatMap((item) => item.sourceRows?.length ? item.sourceRows : [item.row]),
      }, lines.length));
      continue;
    }
    for (const item of block.items) {
      lines.push(decorate({
        desc: (item.desc || "Unnamed carton").replace(/^\s+|\s+$/g, "").replace(/^./, (ch) => ch.toUpperCase()),
        descCn: item.descCn,
        hs: item.hs,
        ctns: item.ctns,
        qty: item.qty || item.ctns,
        cbm: item.cbm,
        kg: item.kg,
        fob: item.fob,
        members: item.desc ? item.desc.split(/\s*,\s*/).filter(Boolean) : [],
        unnamedCartons: item.unnamed ? item.ctns || 1 : 0,
        sourceRows: item.sourceRows?.length ? item.sourceRows : [item.row],
      }, lines.length));
    }
  }
  return lines;
}

export function inspectSheets(sheets: SheetGrid[]): { messy: boolean; reasons: string[]; summaries: SheetSummary[] } {
  const reasons: string[] = [];
  const summaries = sheets.map((sheet) => {
    const parsed = parseSheet({ ...sheet, rows: resolveSheetFormulas(sheet.rows) });
    if (parsed.headerRepeats >= 2) reasons.push(`Sheet "${sheet.name}" repeats the column titles ${parsed.headerRepeats} times.`);
    if (parsed.hasRefErrors) reasons.push(`Sheet "${sheet.name}" contains #REF! or other Excel error cells.`);
    if (parsed.missingFob) reasons.push(`Sheet "${sheet.name}" has no FOB / Amount column.`);
    if (parsed.blocks.length >= 2) reasons.push(`Sheet "${sheet.name}" is stacked as ${parsed.blocks.length} mini-tables.`);
    return {
      name: sheet.name,
      rowCount: sheet.rows.length,
      headerRepeats: parsed.headerRepeats,
      hasRefErrors: parsed.hasRefErrors,
      missingFob: parsed.missingFob,
      printedTotals: parsed.printedTotals,
      previewRows: parsed.previewRows,
    };
  });
  return { messy: reasons.length > 0, reasons: [...new Set(reasons)], summaries };
}

export function deterministicRegroup(sheets: SheetGrid[], file = "packing-list.xlsx"): Omit<RegroupResult, "source" | "notice" | "provider"> {
  const inspected = inspectSheets(sheets);
  const lines: RegroupLine[] = [];
  let rawLineCount = 0;
  let printedTotals: RegroupResult["printedTotals"] = null;
  const notes: string[] = [];
  let nwKg = 0;
  const currencyRows: unknown[][] = [];
  for (const sheet of sheets) {
    const parsed = parseSheet({ ...sheet, rows: resolveSheetFormulas(sheet.rows) });
    nwKg += parsed.nwKg || 0;
    currencyRows.push(...parsed.previewRows, ...sheet.rows.slice(0, 12));
    rawLineCount += parsed.blocks.reduce((sum, block) => sum + block.items.length, 0);
    const sheetLines = linesFromBlocks(parsed.blocks);
    if (sheetLines.length) {
      lines.push(...sheetLines.map((line, index) => ({ ...line, id: `g${lines.length + index + 1}` })));
      if (parsed.printedTotals) printedTotals = parsed.printedTotals;
      if (parsed.headerRepeats > 1) notes.push(`Stripped ${parsed.headerRepeats} repeated header rows on "${sheet.name}".`);
      if (parsed.hasRefErrors) notes.push(`Ignored #REF! noise on "${sheet.name}".`);
      notes.push("Subtotal rows were used as block checks and were not counted twice.");
    }
  }
  const totals = totalsOf(lines);
  if (printedTotals?.cbm != null && !nearly(totals.cbm, printedTotals.cbm, 0.05)) {
    notes.push(`Regrouped CBM ${totals.cbm} differs from the sheet total ${printedTotals.cbm}. Check the packing list.`);
  }
  if (printedTotals?.kg != null && !nearly(totals.kg, printedTotals.kg, 1)) {
    notes.push(`Regrouped weight ${totals.kg} kg differs from the sheet total ${printedTotals.kg} kg. Check the packing list.`);
  }
  if (!lines.some((line) => line.fob)) notes.push("This packing list has no FOB / Amount. Lines can still be imported so FOB can be typed or estimated for ACD.");
  const capped = consolidateForAcd(lines);
  const ready = annotateAcdLines(capped.lines);
  const readyTotals = snapPrintedTotals(totalsOf(ready), printedTotals);
  const highlights = highlightsOf(ready);
  const note = consolidationNote(rawLineCount || ready.length, ready.length);
  notes.push(note);
  if (!canProceedAcd(ready.length)) notes.push(`This ACD pattern list has ${ready.length} lines. Merge or regroup down to ${ACD_LINE_CAP} lines before proceeding.`);
  const currency = invoiceCurrencyInfo(currencyRows.length ? currencyRows : sheets.flatMap((sheet) => sheet.rows), readyTotals.fob);
  if (currency.code !== "USD") {
    notes.push(`Invoice currency is ${currency.label}. Amounts are ${currency.code === "CNY" ? "RMB" : currency.iso} ${readyTotals.fob.toFixed(2)}, not USD. Confirm the conversion rate before ACD.`);
  }
  if (currency.kesHint) notes.push(`The sheet states a KES rate of ${currency.kesHint.rate}.`);
  if (nwKg > 0) notes.push(`Net weight from NW/GW carton marks is ${Math.round(nwKg * 10) / 10} kg.`);
  const summary = ready.length
    ? `${ready.length} regrouped lines · ${readyTotals.ctns} CTNS · ${readyTotals.cbm} CBM · ${readyTotals.kg} kg`
    : "No goods rows could be regrouped from this sheet.";
  return {
    file,
    messy: inspected.messy || rawLineCount > ACD_LINE_CAP || currency.code !== "USD",
    shouldPreview: inspected.messy || rawLineCount > ACD_LINE_CAP || !ready.some((line) => line.fob) || currency.code !== "USD",
    reasons: inspected.reasons,
    sheets: inspected.summaries,
    lines: ready,
    totals: readyTotals,
    highlights,
    printedTotals,
    notes: [...new Set(notes)],
    summary,
    rawLineCount: rawLineCount || ready.length,
    acdLineCount: ready.length,
    consolidationNote: note,
    canProceed: canProceedAcd(ready.length),
    maxAcdLines: ACD_LINE_CAP,
    originalLines: ready,
    previousValues: [],
    currency,
    nwKg: Math.round(nwKg * 10) / 10,
  };
}

function discussCurrency(input: { currency?: InvoiceCurrencyInfo | null; lines: RegroupLine[] }): InvoiceCurrencyInfo {
  if (input.currency?.code) return input.currency;
  return invoiceCurrencyInfo([], totalsOf(input.lines).fob);
}

function linesForPastValue(lines: RegroupLine[], currency: InvoiceCurrencyInfo, sourcePerUsd = 0): RegroupLine[] {
  if (currency.code === "USD") return lines;
  return lines.map((line) => ({ ...line, fob: usdFobForPastValue(line.fob, currency.code, sourcePerUsd) }));
}

function unwrapExcelValue(value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === "object") {
    const item = value as { result?: unknown; text?: unknown; richText?: { text?: string }[]; hyperlink?: unknown; error?: unknown };
    if (item.error != null) return String(item.error);
    if ("result" in item) return unwrapExcelValue(item.result);
    if (typeof item.text === "string") return item.text;
    if (Array.isArray(item.richText)) return item.richText.map((part) => part.text || "").join("");
  }
  return value;
}

export async function gridsFromWorkbook(buffer: Buffer): Promise<SheetGrid[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as unknown as ArrayBuffer);
  return book.worksheets.map((sheet) => {
    const maxRow = Math.min(sheet.rowCount || 0, 3000);
    const maxCol = Math.min(sheet.columnCount || 0, 40);
    const rows: unknown[][] = [];
    for (let r = 1; r <= maxRow; r++) {
      const row: unknown[] = [];
      for (let c = 1; c <= maxCol; c++) {
        const cell = sheet.getCell(r, c);
        const merged = cell.isMerged;
        const master = merged ? cell.master : cell;
        const slave = merged && master && master.address !== cell.address;
        // Slave cells stay empty so a merged description does not rename an unnamed carton,
        // and a merged block weight is not counted on every row.
        const raw = slave ? null : cell.value;
        const unwrapped = slave ? null : unwrapExcelValue(cell.value);
        row.push(unwrapped == null && raw && typeof raw === "object" && "formula" in (raw as object) ? raw : unwrapped);
      }
      rows.push(row);
    }
    return { name: sheet.name, rows };
  });
}

export async function gridsFromUpload(file: File): Promise<{ file: string; sheets: SheetGrid[] }> {
  const name = file.name || "packing-list.xlsx";
  if (!/\.(xlsx|xlsm)$/i.test(name)) throw new Error("Upload an Excel packing list (.xlsx) for AI regrouping");
  const buffer = Buffer.from(await file.arrayBuffer());
  return { file: name, sheets: await gridsFromWorkbook(buffer) };
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function matchFallbackLine(item: Record<string, unknown>, index: number, fallback: RegroupLine[], returnedCount: number) {
  if (typeof item.id === "string") {
    const byId = fallback.find((line) => line.id === item.id);
    if (byId) return byId;
  }
  const rows = Array.isArray(item.sourceRows) ? item.sourceRows.map((part) => Number(part)).filter((n) => Number.isFinite(n)) : [];
  if (rows.length) {
    const byRows = fallback.find((line) => rows.some((row) => line.sourceRows.includes(row)));
    if (byRows) return byRows;
  }
  const desc = String(item.desc || item.description || "").trim().toLowerCase();
  if (desc) {
    const byDesc = fallback.find((line) => line.desc.toLowerCase() === desc);
    if (byDesc) return byDesc;
  }
  return returnedCount === fallback.length ? fallback[index] : undefined;
}

function asLines(value: unknown, fallback: RegroupLine[]): RegroupLine[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const lines = value.map((row, index) => {
    const item = (row || {}) as Record<string, unknown>;
    const prior = matchFallbackLine(item, index, fallback, value.length);
    return decorate({
      id: typeof item.id === "string" ? item.id : prior?.id || `g${index + 1}`,
      desc: String(item.desc || item.description || prior?.desc || `Line ${index + 1}`).slice(0, 240),
      descCn: String(item.descCn || item.desc_cn || prior?.descCn || "").slice(0, 240),
      hs: String(item.hs || item.hsCode || item.hsHint || prior?.hs || "").replace(/[^\d.]/g, "").slice(0, 12),
      ctns: Number(item.ctns ?? item.packages ?? prior?.ctns ?? 0) || 0,
      qty: Number(item.qty ?? item.ctns ?? prior?.qty ?? 0) || 0,
      cbm: Number(item.cbm ?? prior?.cbm ?? 0) || 0,
      kg: Number(item.kg ?? item.gw ?? prior?.kg ?? 0) || 0,
      fob: Number(item.fob ?? item.amount ?? prior?.fob ?? 0) || 0,
      members: Array.isArray(item.members) ? item.members.map((part) => String(part)) : prior?.members || [],
      unnamedCartons: Number(item.unnamedCartons ?? prior?.unnamedCartons ?? 0) || 0,
      sourceRows: Array.isArray(item.sourceRows) ? item.sourceRows.map((part) => Number(part)).filter((n) => Number.isFinite(n)) : prior?.sourceRows || [],
    }, index);
  });
  return lines.filter((line) => !isSummaryFooterRow(line.desc, line.hs) && !isSummaryFooterRow(line.descCn, line.hs));
}

function totalsMatch(a: RegroupTotals, b: RegroupTotals) {
  return nearly(a.ctns, b.ctns, 0.01) && nearly(a.cbm, b.cbm, 0.05) && nearly(a.kg, b.kg, 1);
}

function totalsDecreased(before: RegroupTotals, after: RegroupTotals) {
  return after.ctns < before.ctns - 0.01 || after.cbm < before.cbm - 0.05 || after.kg < before.kg - 1;
}

const XAI_PACKING_MODELS = [
  "grok-4-1-fast-reasoning",
  "grok-4-fast-reasoning",
  "grok-4-1-fast-non-reasoning",
  "grok-3-fast",
  "grok-4.7",
];

const XAI_DISCUSS_MODELS = [
  "grok-4-1-fast-non-reasoning",
  "grok-4-fast-non-reasoning",
  "grok-3-fast",
  "grok-4-1-fast-reasoning",
];

const DISCUSS_MODEL_TIMEOUT_MS: Record<string, number> = {
  "grok-4-1-fast-non-reasoning": 18_000,
  "grok-4-fast-non-reasoning": 15_000,
  "grok-3-fast": 12_000,
};

export function xaiPackingModels(env: NodeJS.ProcessEnv) {
  return [...new Set([env.XAI_PACKING_MODEL, env.XAI_MODEL, ...XAI_PACKING_MODELS].map((model) => String(model || "").trim()).filter(Boolean))];
}

export function xaiDiscussModels(env: NodeJS.ProcessEnv) {
  return [...new Set([env.XAI_PACKING_MODEL, env.XAI_MODEL, ...XAI_DISCUSS_MODELS].map((model) => String(model || "").trim()).filter(Boolean))];
}

export function discussAttemptTimeoutMs(model: string, env: NodeJS.ProcessEnv, remainingMs: number, laterModels: number) {
  const parsed = Number(env.PACKING_AI_TIMEOUT_MS);
  const envTimeoutSet = Number.isFinite(parsed) && parsed > 0;
  const envCap = envTimeoutSet ? parsed : packingAiTimeoutMs(env);
  const namedCap = DISCUSS_MODEL_TIMEOUT_MS[String(model || "").trim()] ?? remainingMs;
  const cap = envTimeoutSet ? envCap : Math.min(envCap, namedCap);
  if (laterModels <= 0) return Math.max(1, Math.min(cap, remainingMs));
  const slice = envTimeoutSet ? 1 : 1_000;
  const reserve = laterModels * slice;
  if (remainingMs > cap + reserve) return Math.max(1, Math.min(cap, remainingMs));
  const fair = Math.max(1, Math.floor(remainingMs / (laterModels + 1)));
  return Math.max(1, Math.min(cap, remainingMs, Math.max(fair, remainingMs - reserve)));
}

export function xaiModelSupportsReasoningEffort(model: string) {
  const name = String(model || "").trim().toLowerCase();
  if (!name || /non-reasoning/.test(name)) return false;
  if (/reasoning/.test(name)) return true;
  return /^grok-4(?:\.\d+)?$/.test(name);
}

function packingXaiAttemptLog(discuss: boolean, kind: "ok" | "fail", model: string, status: string | number, durationMs: number) {
  const prefix = discuss ? "packing-regroup discuss xai" : "packing-regroup xai";
  const line = kind === "ok"
    ? `${prefix} ok model=${model} ${durationMs}ms`
    : `${prefix} fail model=${model} status=${status} ${durationMs}ms`;
  if (kind === "ok") console.info(line);
  else console.error(line);
}

function shortPackingNote(text: string, max = 80) {
  const value = String(text || "").trim();
  return value && value.length <= max ? value : "";
}

export function compactPackingLines(lines: RegroupLine[]) {
  return lines.map((line, index) => {
    const item: Record<string, unknown> = {
      index: index + 1,
      id: line.id,
      desc: line.desc,
      ctns: line.ctns,
      cbm: line.cbm,
      kg: line.kg,
      fob: line.fob,
      hsCode: line.hs,
    };
    const descCn = shortPackingNote(line.descCn);
    if (descCn) item.descCn = descCn;
    if (line.scannerSensitive) item.scannerSensitive = true;
    return item;
  });
}

function compactPreviousHints(previous: PreviousValueHint[]) {
  return previous.slice(0, 12).map((hint) => ({
    description: hint.description,
    hsCode: hint.hsCode,
    fobUsd: hint.fobUsd,
    fobPerKgUsd: hint.fobPerKgUsd,
    grossKg: hint.grossKg,
  }));
}

export function packingAiTimeoutMs(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number(env.PACKING_AI_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : PACKING_AI_FETCH_TIMEOUT_MS;
}

export function packingAiBudgetMs(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number(env.PACKING_AI_BUDGET_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : PACKING_AI_ROUTE_BUDGET_MS;
}

function isTimeoutError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const item = error as { name?: string; message?: string };
  return item.name === "TimeoutError" || item.name === "AbortError" || /timed out|aborted|TimeoutError/i.test(String(item.message || ""));
}

async function fetchWithBudget(fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number, deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    const error = new Error("AI packing call timed out");
    error.name = "TimeoutError";
    throw error;
  }
  const ms = Math.max(1, Math.min(timeoutMs, remaining));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const timeout = new Promise<never>((_, reject) => {
    const fail = () => {
      const error = new Error("AI packing call timed out");
      error.name = "TimeoutError";
      reject(error);
    };
    if (controller.signal.aborted) fail();
    else controller.signal.addEventListener("abort", fail, { once: true });
  });
  try {
    return await Promise.race([
      fetchImpl(url, { ...init, signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function callProvider(system: string, user: string, fetchImpl: typeof fetch, env: NodeJS.ProcessEnv, options: { discuss?: boolean; timeoutMs?: number; deadline?: number } = {}) {
  const provider = detectAiProvider(env);
  if (!provider) return { provider: null, raw: "", model: "" };
  const timeoutMs = options.timeoutMs ?? packingAiTimeoutMs(env);
  const deadline = options.deadline ?? (Date.now() + packingAiBudgetMs(env));
  const discuss = Boolean(options.discuss);
  const postJson = (url: string, headers: Record<string, string>, body: Record<string, unknown>, attemptTimeoutMs = timeoutMs) => fetchWithBudget(fetchImpl, url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }, attemptTimeoutMs, deadline);
  if (provider.name === "anthropic") {
    const response = await postJson(provider.url, { "content-type": "application/json", "x-api-key": provider.key, "anthropic-version": "2023-06-01" }, { model: provider.model, max_tokens: PACKING_AI_MAX_TOKENS, system, messages: [{ role: "user", content: user }] });
    if (!response.ok) {
      console.error(`Anthropic packing call failed model=${provider.model} status=${response.status}`);
      throw new Error(`AI provider returned ${response.status}`);
    }
    const body = await response.json() as { content?: { text?: string }[] };
    return { provider: provider.name, raw: body.content?.map((part) => part.text || "").join("\n") || "", model: provider.model };
  }
  const models = provider.name === "xai" ? (discuss ? xaiDiscussModels(env) : xaiPackingModels(env)) : [provider.model];
  let lastStatus = 0;
  let lastModel = models[0] || provider.model;
  let timedOut = false;
  for (let modelIndex = 0; modelIndex < models.length; modelIndex++) {
    const model = models[modelIndex];
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const laterModels = models.length - modelIndex - 1;
    const attemptTimeoutMs = discuss
      ? discussAttemptTimeoutMs(model, env, remaining, laterModels)
      : timeoutMs;
    const post = (body: Record<string, unknown>) => postJson(provider.url, { "content-type": "application/json", authorization: `Bearer ${provider.key}` }, body, attemptTimeoutMs);
    const variants: Record<string, unknown>[] = [];
    const base: Record<string, unknown> = {
      model,
      temperature: discuss ? 0.4 : 0.1,
      max_tokens: PACKING_AI_MAX_TOKENS,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    };
    const withJson = { ...base, response_format: { type: "json_object" } };
    if (provider.name === "xai" && xaiModelSupportsReasoningEffort(model)) {
      variants.push({ ...withJson, reasoning_effort: "low" });
    }
    variants.push(withJson);
    variants.push(base);
    for (const payload of variants) {
      if (payload.reasoning_effort === "high") delete payload.reasoning_effort;
      lastModel = model;
      const attemptStarted = Date.now();
      try {
        const response = await post(payload);
        const durationMs = Date.now() - attemptStarted;
        lastStatus = response.status;
        if (response.ok) {
          const body = await response.json() as { choices?: { message?: { content?: string } }[] };
          if (provider.name === "xai") packingXaiAttemptLog(discuss, "ok", model, response.status, durationMs);
          return { provider: provider.name, raw: body.choices?.[0]?.message?.content || "", model };
        }
        if (provider.name === "xai") packingXaiAttemptLog(discuss, "fail", model, response.status, durationMs);
        else console.error(`xAI/OpenAI packing call failed model=${model} status=${response.status} discuss=${discuss} reasoning=${"reasoning_effort" in payload} json=${"response_format" in payload}`);
        if (response.status !== 400 && response.status !== 404) {
          throw new Error(`AI provider returned ${response.status} for model ${model}`);
        }
      } catch (error) {
        const durationMs = Date.now() - attemptStarted;
        if (isTimeoutError(error)) {
          timedOut = true;
          if (provider.name === "xai") packingXaiAttemptLog(discuss, "fail", model, "timeout", durationMs);
          break;
        }
        throw error;
      }
    }
  }
  if (timedOut) {
    const error = new Error("AI packing call timed out");
    error.name = "TimeoutError";
    throw error;
  }
  throw new Error(`AI provider returned ${lastStatus} for model ${lastModel}`);
}

function finish(base: Omit<RegroupResult, "source" | "notice" | "provider">, source: RegroupResult["source"], notice: string, provider: string | null, previous: PreviousValueHint[] = []): RegroupResult {
  const decorated = base.lines.map((line, index) => decorate(line, index));
  const capped = decorated.length > ACD_LINE_CAP ? consolidateForAcd(decorated).lines : decorated;
  const lines = annotateAcdLines(capped, previous);
  const originalSource = base.originalLines?.length ? base.originalLines : lines;
  const originalLines = annotateAcdLines(originalSource.map((line, index) => decorate(line, index)), previous);
  const note = consolidationNote(base.rawLineCount || lines.length, lines.length);
  return {
    ...base,
    lines,
    originalLines,
    previousValues: previous.length ? previous : base.previousValues || [],
    totals: snapPrintedTotals(totalsOf(lines), base.printedTotals),
    highlights: highlightsOf(lines),
    acdLineCount: lines.length,
    consolidationNote: note,
    canProceed: canProceedAcd(lines.length),
    maxAcdLines: ACD_LINE_CAP,
    source,
    notice,
    provider,
  };
}

export function applyPreviousHints(result: RegroupResult, previous: PreviousValueHint[]): RegroupResult {
  if (!previous.length) return { ...result, previousValues: result.previousValues || [] };
  return finish(result, result.source, result.notice, result.provider, previous);
}

export async function regroupPackingList(input: {
  sheets: SheetGrid[];
  file?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  previousValues?: PreviousValueHint[];
}): Promise<RegroupResult> {
  const env = input.env || process.env;
  const previous = input.previousValues || [];
  const base = deterministicRegroup(input.sheets, input.file || "packing-list.xlsx");
  const provider = detectAiProvider(env);
  const stampOriginal = (result: RegroupResult): RegroupResult => ({ ...result, originalLines: result.lines.map((line, index) => decorate(line, index)) });
  if (!provider) return stampOriginal(finish(base, "no-key", REGROUP_KEY_MISSING_NOTICE, null, previous));
  const started = Date.now();
  try {
    const { raw, provider: name } = await callProvider(
      "You regroup messy packing lists for Kenya customs. Never invent or change CTNS, CBM or KG totals. Keep unnamed cartons. Strip repeated headers, subtotals and #REF!. You may merge related machines, keep Chinese/English names, and suggest HS codes. FOB may be 0. If currency.code is not USD, the FOB figures are in that currency, not USD — say so in the summary and never treat RMB/CNY as dollars. Reply JSON only: {\"lines\":[{\"id\":\"\",\"desc\":\"\",\"descCn\":\"\",\"hs\":\"\",\"ctns\":0,\"cbm\":0,\"kg\":0,\"fob\":0,\"members\":[],\"sourceRows\":[]}],\"summary\":\"short\"}.",
      JSON.stringify({
        file: base.file,
        totals: base.totals,
        printedTotals: base.printedTotals,
        currency: base.currency,
        lines: compactPackingLines(base.lines),
        sheets: base.sheets.map((sheet) => ({ name: sheet.name, rowCount: sheet.rowCount, previewRows: sheet.previewRows.slice(0, 12) })),
      }),
      input.fetchImpl || fetch,
      env,
      { timeoutMs: packingAiTimeoutMs(env), deadline: started + packingAiBudgetMs(env) },
    );
    const parsed = parseJsonObject(raw);
    const lines = parsed ? asLines(parsed.lines, base.lines) : null;
    if (!lines || !totalsMatch(totalsOf(lines), base.totals)) {
      console.info(`packing-regroup AI fallback ${Date.now() - started}ms provider=${name || provider.name}`);
      return stampOriginal(finish(base, "fallback", "The AI regrouping could not be trusted, so the built-in regrouper kept the sheet quantities.", name, previous));
    }
    const summary = typeof parsed?.summary === "string" && parsed.summary.trim() ? parsed.summary.trim().slice(0, 400) : base.summary;
    console.info(`packing-regroup AI ok ${Date.now() - started}ms provider=${name || provider.name}`);
    return stampOriginal(finish({ ...base, lines, summary, originalLines: lines }, "ai", "", name, previous));
  } catch (error) {
    const timedOut = isTimeoutError(error);
    const notice = timedOut
      ? "The AI service timed out, so the built-in regrouper cleaned the packing list."
      : "The AI service could not be reached, so the built-in regrouper cleaned the packing list.";
    console.error(`packing-regroup AI ${timedOut ? "timeout" : "error"} ${Date.now() - started}ms`, error instanceof Error ? error.message : error);
    return stampOriginal(finish(base, "fallback", notice, provider.name, previous));
  }
}

function findLine(lines: RegroupLine[], text: string) {
  const needle = text.toLowerCase();
  return lines.findIndex((line) => `${line.desc} ${line.descCn} ${line.members.join(" ")}`.toLowerCase().includes(needle));
}

function explainTotals(result: { lines: RegroupLine[]; totals: RegroupTotals; highlights: RegroupHighlights }) {
  const parts = result.lines.map((line) => `${line.desc}: ${line.ctns} CTNS, ${line.cbm} CBM, ${line.kg} kg`);
  const cbm = result.highlights.biggestCbm;
  const kg = result.highlights.biggestWeight;
  return `The ${result.totals.cbm} CBM is the sum of the regrouped lines, not a second count of the subtotals. ${parts.join("; ")}. Biggest CBM is ${cbm?.desc} at ${cbm?.cbm} CBM. Biggest weight is ${kg?.desc} at ${kg?.kg} kg. Cartons add to ${result.totals.ctns} CTNS and ${result.totals.kg} kg.`;
}

function cleanChatReply(reply: string) {
  return String(reply || "")
    .replace(/\s*Past ACD:\s*similar goods were declared around [^.]{0,80}please take note\.?/gi, "")
    .replace(/\s*Market value note:[^.]{0,220}please take note(?: before declaring FOB)?\.?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cargoStillPresent(line: RegroupLine, next: RegroupLine[]) {
  return next.some((candidate) => {
    if (line.id && candidate.id && line.id === candidate.id) return true;
    if (line.sourceRows.length && candidate.sourceRows.length && line.sourceRows.some((row) => candidate.sourceRows.includes(row))) return true;
    if (line.members.length && candidate.members.some((member) => line.members.includes(member))) return true;
    return nearly(candidate.ctns, line.ctns, 0.01) && nearly(candidate.cbm, line.cbm, 0.05) && nearly(candidate.kg, line.kg, 1) && candidate.ctns > 0;
  });
}

export function scannerCargoDropped(current: RegroupLine[], next: RegroupLine[]) {
  if (!totalsDecreased(totalsOf(current), totalsOf(next))) return [];
  return current.filter((line) => (line.scannerSensitive || lineIsNeeded(line) || lineIsScannerSensitive(line)) && !cargoStillPresent(line, next));
}

function parseLineIndex(text: string, lines: RegroupLine[]) {
  if (/\b(first|1st)\b/i.test(text) || /\b(?:line|item|row)\s*1\b/i.test(text)) return 0;
  const numbered = text.match(/\b(?:line|item|row)\s*(\d+)\b/i);
  if (numbered) {
    const index = Number(numbered[1]) - 1;
    if (index >= 0 && index < lines.length) return index;
  }
  return -1;
}

function parseRename(text: string, lines: RegroupLine[]) {
  const named = text.match(/\b(?:call|rename|name|reword)\s+(?:the\s+)?(?:first|1st|line\s*1|item\s*1)\s+(?:item|line|row)?\s*(?:to|as)?\s*["']?(.+?)["']?\s*$/i)
    || text.match(/\b(?:call|rename|name)\s+(?:the\s+)?(?:line|item|row)\s*(\d+)\s+(?:to|as)?\s*["']?(.+?)["']?\s*$/i)
    || text.match(/\brename\s+["']?(.+?)["']?\s+(?:to|as)\s+["']?(.+?)["']?\s*$/i);
  if (!named) return null;
  if (named.length === 3 && /^\d+$/.test(named[1] || "")) {
    const index = Number(named[1]) - 1;
    const desc = String(named[2] || "").trim();
    return index >= 0 && index < lines.length && desc ? { index, desc } : null;
  }
  if (named.length === 3 && named[2] && !/^\d+$/.test(named[1] || "")) {
    const index = findLine(lines, named[1]);
    const desc = String(named[2] || "").trim();
    return index >= 0 && desc ? { index, desc } : null;
  }
  const desc = String(named[1] || "").trim();
  const index = parseLineIndex(text, lines);
  return desc && index >= 0 ? { index, desc } : (desc ? { index: 0, desc } : null);
}

function wantsRestore(text: string) {
  return /\b(restore|put (?:it|them|that) back|re-?add|bring (?:it|them) back|undo(?: the)? remov(?:e|al)|did not say remove|didn't say remove|i did not say remove)\b/i.test(text);
}

function lastRequestedName(history: ChatTurn[] | undefined, message: string) {
  const turns = [...(history || []).map((turn) => turn.text), message];
  for (let i = turns.length - 1; i >= 0; i--) {
    const parsed = parseRename(turns[i], [{ desc: "x" } as RegroupLine]);
    if (parsed?.desc) return parsed.desc;
    const loose = turns[i].match(/\b(?:call|rename|name)\s+(?:the\s+)?(?:first\s+)?(?:item|line)?\s*(.+)$/i);
    if (loose?.[1] && /machine|accessor|rebar|filling|dispenser/i.test(loose[1])) return loose[1].trim();
  }
  return "";
}

function restoreMissingLines(current: RegroupLine[], original: RegroupLine[]) {
  if (!original.length) return current;
  const covered = new Set(current.flatMap((line) => line.sourceRows || []));
  const missing = original.filter((line) => {
    if (line.sourceRows.length) return line.sourceRows.some((row) => !covered.has(row));
    return !cargoStillPresent(line, current);
  });
  if (!missing.length) return current;
  const next = current.map((line, index) => decorate(line, index));
  for (const line of missing) {
    const origIndex = original.findIndex((item) => item.id === line.id || (item.sourceRows[0] != null && item.sourceRows[0] === line.sourceRows[0]));
    next.splice(Math.max(0, Math.min(origIndex < 0 ? next.length : origIndex, next.length)), 0, decorate(line, origIndex < 0 ? next.length : origIndex));
  }
  return next.map((line, index) => decorate(line, index));
}

function combineNamedLines(text: string, lines: RegroupLine[]) {
  if (!/\b(combine|merge|join)\b/i.test(text) || /combine all|merge all|one line|steel machinery/i.test(text)) return null;
  const indexes = new Set<number>();
  const numbered = [...text.matchAll(/\b(?:line|item|row)s?\s*(\d+)\b/gi)].map((match) => Number(match[1]) - 1);
  numbered.forEach((index) => { if (index >= 0 && index < lines.length) indexes.add(index); });
  for (const needle of ["rebar", "woodworking", "filling", "cutting", "fuel"]) {
    if (new RegExp(needle, "i").test(text)) {
      const index = findLine(lines, needle);
      if (index >= 0) indexes.add(index);
    }
  }
  if (indexes.size < 2 && /\b(combine|merge)\b.+\band\b/i.test(text) && lines.length >= 2) {
    indexes.add(0);
    indexes.add(1);
  }
  if (indexes.size < 2) return null;
  const picked = [...indexes].sort((a, b) => a - b);
  const group = picked.map((index) => lines[index]);
  const merged = decorate({
    desc: group.map((line) => line.desc.replace(/\s*\(\+ .*unnamed cartons?\)/, "")).join(" & "),
    descCn: [...new Set(group.map((line) => line.descCn).filter(Boolean))].join("，"),
    hs: group.find((line) => line.hs)?.hs || "",
    ctns: group.reduce((sum, line) => sum + line.ctns, 0),
    qty: group.reduce((sum, line) => sum + line.qty, 0),
    cbm: group.reduce((sum, line) => sum + line.cbm, 0),
    kg: group.reduce((sum, line) => sum + line.kg, 0),
    fob: group.reduce((sum, line) => sum + line.fob, 0),
    members: group.flatMap((line) => line.members.length ? line.members : [line.desc]),
    unnamedCartons: group.reduce((sum, line) => sum + line.unnamedCartons, 0),
    sourceRows: group.flatMap((line) => line.sourceRows),
  }, picked[0]);
  const next = lines.filter((_, index) => !indexes.has(index));
  next.splice(picked[0], 0, merged);
  return next.map((line, index) => decorate(line, index));
}

function listSummary(lines: RegroupLine[]) {
  const totals = totalsOf(lines);
  return lines.length
    ? `${lines.length} regrouped lines · ${totals.ctns} CTNS · ${totals.cbm} CBM · ${totals.kg} kg`
    : "No goods rows could be regrouped from this sheet.";
}

function honestReply(reply: string, before: RegroupLine[], after: RegroupLine[], changed: boolean, pendingPlan?: PendingFoldPlan<RegroupLine> | null) {
  const cleaned = cleanChatReply(reply);
  if (/customs scanner/i.test(cleaned) && !claimedListChange(cleaned)) return cleaned;
  const claimed = claimedListChange(cleaned);
  const actuallyChanged = changed || JSON.stringify(before.map((line) => `${line.desc}|${line.ctns}|${line.cbm}|${line.kg}`)) !== JSON.stringify(after.map((line) => `${line.desc}|${line.ctns}|${line.cbm}|${line.kg}`));
  if (claimed && !actuallyChanged) {
    if (pendingPlan?.items.length) {
      if (/\b(updated the table|list updated|table now|already (?:trimmed|updated|folded))\b/i.test(cleaned)) return formatFoldPreview(pendingPlan);
      return cleaned;
    }
    const totals = totalsOf(after);
    return `The list is unchanged: ${after.length} lines, ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg. Tell me the exact rename, combine, restore, fold or removal you want.`;
  }
  return cleaned || reply;
}

function previewReply(plan: PendingFoldPlan<RegroupLine>, extra = "") {
  const totals = totalsOf(plan.proposedLines);
  const keep = plan.dropTotals
    ? `If you confirm, those quantities leave the container totals.`
    : `Folding keeps the container at ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`;
  return `${extra ? `${extra} ` : ""}${formatFoldPreview(plan)} ${keep}`.trim();
}

function pendingBits(plan: PendingFoldPlan<RegroupLine> | null | undefined) {
  return {
    pendingPlan: plan || null,
    itemsToRemove: plan?.itemsToRemove || [],
    pendingAction: plan?.pendingAction || null,
  };
}

export function fallbackDiscuss(message: string, current: { lines: RegroupLine[]; totals: RegroupTotals; highlights: RegroupHighlights; sheets?: SheetSummary[]; history?: ChatTurn[]; originalLines?: RegroupLine[]; pendingRemoval?: string; pendingPlan?: PendingFoldPlan<RegroupLine> | null }): { reply: string; lines: RegroupLine[]; changed: boolean; allowTotalChange?: boolean; pendingRemoval?: string; pendingPlan?: PendingFoldPlan<RegroupLine> | null } {
  const text = message.trim();
  const lower = text.toLowerCase();
  let lines = annotateAcdLines(current.lines.map((line, index) => decorate(line, index)));
  const original = (current.originalLines?.length ? current.originalLines : current.lines).map((line, index) => decorate(line, index));

  if (!text) {
    return { reply: "Tell me what to change — merge a carton, split a machine, set an HS code, or ask why a total looks the way it does.", lines, changed: false };
  }

  const pendingPlan = parsePendingPlan<RegroupLine>(current.pendingPlan);
  if (pendingPlan && userConfirmedPlan(text)) {
    const next = annotateAcdLines(pendingPlan.proposedLines.map((line, index) => decorate(line, index)));
    const totals = totalsOf(next);
    return {
      reply: pendingPlan.dropTotals
        ? `Removed those items and updated the table to ${next.length} lines. Totals are now ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`
        : `Folded those items into the kept lines and updated the table to ${next.length} lines. Totals stay ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`,
      lines: next,
      changed: true,
      allowTotalChange: pendingPlan.dropTotals,
      pendingRemoval: "",
      pendingPlan: null,
    };
  }

  const pending = pendingScannerRemoval(current.history, current.pendingRemoval);
  const confirmRemove = userConfirmedRemoval(text, pending);
  if (confirmRemove && pending) {
    const needle = pending.toLowerCase();
    const index = lines.findIndex((line) => {
      const blob = `${line.desc} ${line.descCn} ${line.members.join(" ")}`.toLowerCase();
      return line.desc === pending || blob.includes(needle) || needle.includes(line.desc.toLowerCase()) || line.members.some((member) => needle.includes(member.toLowerCase()));
    });
    if (index >= 0) {
      const removed = lines[index];
      lines = lines.filter((_, i) => i !== index).map((line, i) => decorate(line, i));
      return { reply: `Taken ${removed.desc} off the pattern list after you confirmed. Totals are now ${totalsOf(lines).ctns} CTNS, ${totalsOf(lines).cbm} CBM, ${totalsOf(lines).kg} kg.`, lines: annotateAcdLines(lines), changed: true, allowTotalChange: true, pendingRemoval: "" };
    }
    return { reply: `I still have ${pending} waiting for a confirmed removal, but I could not match that line on the current list.`, lines, changed: false, pendingRemoval: pending };
  }
  const target = scannerRemovalTarget(text, lines);
  if (target && !confirmRemove && !wantsTrimOrFold(text) && !parseTargetLineCount(text)) {
    return { reply: scannerPushback(target.desc), lines, changed: false, pendingRemoval: target.desc };
  }

  if (wantsRestore(text) || /gave you a name|combine it/i.test(text)) {
    const restored = restoreMissingLines(lines, original);
    const missingIndex = restored.findIndex((line) => !lines.some((currentLine) => currentLine.id === line.id || (line.sourceRows[0] != null && currentLine.sourceRows.includes(line.sourceRows[0]))));
    const requested = parseRename(text, restored)?.desc || lastRequestedName(current.history, text);
    const renameIndex = missingIndex >= 0 ? missingIndex : (parseRename(text, restored)?.index ?? 0);
    if (requested && restored[renameIndex]) {
      restored[renameIndex] = decorate({ ...restored[renameIndex], desc: requested.replace(/^it\s+/i, "") }, renameIndex);
    }
    const changed = JSON.stringify(restored.map((line) => line.desc + line.ctns)) !== JSON.stringify(lines.map((line) => line.desc + line.ctns));
    const totals = totalsOf(restored);
    return {
      reply: changed
        ? `Restored the missing cargo${requested ? ` and named line ${renameIndex + 1} "${requested.replace(/^it\s+/i, "")}"` : ""}. Totals are back to ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`
        : `Nothing was missing from the original regrouped list. Totals stay ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`,
      lines: annotateAcdLines(restored),
      changed,
      allowTotalChange: true,
    };
  }

  const rename = parseRename(text, lines);
  if (rename && lines[rename.index] && !/\b(remove|delete|drop|exclude)\b/i.test(text)) {
    const before = lines[rename.index];
    lines[rename.index] = decorate({ ...before, desc: rename.desc }, rename.index);
    return {
      reply: `Renamed line ${rename.index + 1} to "${rename.desc}". It still carries ${before.ctns} CTNS, ${before.cbm} CBM and ${before.kg} kg, so the shipment totals stay ${current.totals.ctns} CTNS, ${current.totals.cbm} CBM, ${current.totals.kg} kg.`,
      lines: annotateAcdLines(lines),
      changed: true,
    };
  }

  const combined = combineNamedLines(text, lines);
  if (combined) {
    return {
      reply: `Combined those lines and kept every carton. Totals stay ${totalsOf(combined).ctns} CTNS, ${totalsOf(combined).cbm} CBM, ${totalsOf(combined).kg} kg.`,
      lines: annotateAcdLines(combined),
      changed: true,
    };
  }

  if (/\bwhy\b|\bhow come\b|explain|what(?:'s| is) the (cbm|weight|total)/i.test(text) || /58\.34|18667|440/.test(text)) {
    return { reply: explainTotals({ ...current, lines }), lines, changed: false };
  }

  const hsMatch = text.match(/\b(?:hs|h\.s\.?)\s*([0-9]{4}(?:\.[0-9]{2})?)/i) || text.match(/\b(8413\.11|8462|8465|6804)\b/);
  const splitFill = /split|rename|call|treat/i.test(text) && /filling|加油|fuel\s*dispens/i.test(text);
  if (splitFill || (/fuel\s*dispens/i.test(text) && hsMatch)) {
    const index = findLine(lines, "filling") >= 0 ? findLine(lines, "filling") : findLine(lines, "加油");
    if (index >= 0) {
      const hs = (hsMatch?.[1] || "8413.11").replace(".", "");
      lines[index] = decorate({ ...lines[index], desc: "Fuel dispensers (Filling machine)", hs: hs.padEnd(8, "0").slice(0, 8) }, index);
      return {
        reply: `Done — Filling machine is now Fuel dispensers under ${lines[index].hsHint || "HS 8413.11"}. CTNS, CBM and kg stay exactly as on the packing list, so the shipment totals do not move.`,
        lines,
        changed: true,
      };
    }
  }

  if (/merge|combine|join/i.test(text) && /unnamed|carton/i.test(text)) {
    const unnamedIndex = lines.findIndex((line) => /unnamed/i.test(line.desc) && line.members.length <= 1);
    const targetNeedle = /stirrup/i.test(text) ? "stirrup" : /rebar/i.test(text) ? "rebar" : "";
    const targetIndex = targetNeedle ? findLine(lines, targetNeedle) : lines.findIndex((line) => line.unnamedCartons > 0 || /rebar/i.test(line.desc));
    if (unnamedIndex >= 0 && targetIndex >= 0 && unnamedIndex !== targetIndex) {
      const unnamed = lines[unnamedIndex];
      const target = lines[targetIndex];
      const merged = decorate({
        ...target,
        desc: `${target.desc.replace(/\s*\(\+ .*unnamed cartons?\)/, "")} (+ ${(target.unnamedCartons || 0) + (unnamed.ctns || 1)} unnamed carton)`,
        ctns: target.ctns + unnamed.ctns,
        cbm: target.cbm + unnamed.cbm,
        kg: target.kg + unnamed.kg,
        unnamedCartons: (target.unnamedCartons || 0) + (unnamed.ctns || 1),
        members: [...target.members, ...unnamed.members],
        sourceRows: [...target.sourceRows, ...unnamed.sourceRows],
      }, targetIndex);
      lines = lines.filter((_, index) => index !== unnamedIndex).map((line, index) => (index === (targetIndex > unnamedIndex ? targetIndex - 1 : targetIndex) ? merged : decorate(line, index)));
      return { reply: "Merged that unnamed carton into the machine line. I kept its CBM and cartons so nothing disappeared from the total.", lines, changed: true };
    }
    if (targetIndex >= 0 && lines[targetIndex].unnamedCartons) {
      return { reply: `That unnamed carton is already inside "${lines[targetIndex].desc}". Totals stay ${current.totals.ctns} CTNS, ${current.totals.cbm} CBM, ${current.totals.kg} kg.`, lines, changed: false };
    }
  }

  if (/combine all|merge all|one line|steel machinery/i.test(text)) {
    const steel = lines.filter((line) => /rebar|machine|filling|woodworking|steel|bender|cutter/i.test(`${line.desc} ${line.descCn}`));
    const rest = lines.filter((line) => !steel.includes(line));
    if (steel.length >= 2) {
      const merged = decorate({
        desc: "Steel machinery and related equipment",
        descCn: [...new Set(steel.map((line) => line.descCn).filter(Boolean))].join("，"),
        hs: steel.find((line) => line.hs)?.hs || "",
        ctns: steel.reduce((sum, line) => sum + line.ctns, 0),
        qty: steel.reduce((sum, line) => sum + line.qty, 0),
        cbm: steel.reduce((sum, line) => sum + line.cbm, 0),
        kg: steel.reduce((sum, line) => sum + line.kg, 0),
        fob: steel.reduce((sum, line) => sum + line.fob, 0),
        members: steel.flatMap((line) => line.members.length ? line.members : [line.desc]),
        unnamedCartons: steel.reduce((sum, line) => sum + line.unnamedCartons, 0),
        sourceRows: steel.flatMap((line) => line.sourceRows),
      }, 0);
      lines = [merged, ...rest].map((line, index) => decorate(line, index));
      return { reply: "Combined the steel machinery into one line and left the other goods as they were. Overall CTNS / CBM / kg are unchanged.", lines, changed: true };
    }
  }

  if (/split/i.test(text) && /rebar/i.test(text)) {
    const index = findLine(lines, "rebar");
    if (index >= 0 && lines[index].members.length > 1) {
      const group = lines[index];
      const parts = group.members.map((name, memberIndex) => decorate({
        desc: name,
        descCn: "",
        hs: group.hs,
        ctns: memberIndex === 0 ? Math.max(1, group.ctns - (group.members.length - 1) - group.unnamedCartons) : 1,
        qty: 1,
        cbm: round3(group.cbm / group.members.length),
        kg: memberIndex === 0 ? group.kg : 0,
        fob: 0,
        members: [name],
        unnamedCartons: 0,
        sourceRows: group.sourceRows,
      }, memberIndex));
      if (group.unnamedCartons) {
        parts.push(decorate({
          desc: "Unnamed carton",
          descCn: "",
          hs: "",
          ctns: group.unnamedCartons,
          qty: group.unnamedCartons,
          cbm: 0,
          kg: 0,
          fob: 0,
          members: [],
          unnamedCartons: group.unnamedCartons,
          sourceRows: group.sourceRows,
        }, parts.length));
      }
      lines = [...lines.slice(0, index), ...parts, ...lines.slice(index + 1)].map((line, i) => decorate(line, i));
      return { reply: "Split the rebar block into its named machines plus the unnamed carton. Tell me if you want any of those merged again.", lines, changed: true };
    }
  }

  if (hsMatch) {
    const target = /cutting|wheel|砂轮/.test(lower) ? "cutting" : /wood/.test(lower) ? "wood" : /rebar/.test(lower) ? "rebar" : /fill|fuel|加油/.test(lower) ? "filling" : "";
    const index = target ? findLine(lines, target) : 0;
    if (index >= 0) {
      const hs = hsMatch[1].replace(".", "");
      lines[index] = decorate({ ...lines[index], hs: hs.length === 6 ? `${hs}00` : hs }, index);
      return { reply: `Set HS ${lines[index].hs} on "${lines[index].desc}". Quantities are unchanged.`, lines, changed: true };
    }
  }

  const followUpTrim = wantsTrimOrFold(text) || userConfirmedPlan(text) || /\b(remove the rest|lets have|let's have|the \d+)\b/i.test(text);
  const targetCount = parseTargetLineCount(text, followUpTrim ? current.history : []) || (wantsTrimOrFold(text) ? Math.min(8, Math.max(1, lines.length - 1)) : null);
  if (targetCount && lines.length > targetCount) {
    const plan = proposeFoldPlan(lines, targetCount, { message: text, dropTotals: wantsDropTotals(text) });
    if (wantsApplyTrim(text, current.history, pendingPlan)) {
      const next = annotateAcdLines(plan.proposedLines.map((line, index) => decorate(line, index)));
      const totals = totalsOf(next);
      return {
        reply: plan.dropTotals
          ? `Updated the table to ${next.length} lines and dropped the listed quantities. Totals are now ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`
          : `Folded the extra lines into the kept ${next.length} and updated the table. Totals stay ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`,
        lines: next,
        changed: true,
        allowTotalChange: plan.dropTotals,
        pendingPlan: null,
      };
    }
    const keepIndexes = pickKeepIndexes(lines, targetCount, text);
    return { reply: previewReply(plan, explainKeepSelection(lines, keepIndexes, totalsOf(plan.proposedLines))), lines, changed: false, pendingPlan: plan };
  }

  return {
    reply: `I can merge, split, rename or set HS codes, and I will keep ${current.totals.ctns} CTNS / ${current.totals.cbm} CBM / ${current.totals.kg} kg unless you change a quantity. Try "split Filling machine into fuel dispensers HS 8413.11" or ask why the CBM is ${current.totals.cbm}.`,
    lines,
    changed: false,
  };
}

const DISCUSS_SYSTEM = `You are Grok, sitting with a senior Kenya Mombasa clearing and forwarding colleague while you agree an ACD pattern list.
Talk like Grok: sharp, direct, varied, and useful. Answer the actual question or comment. Do not use canned templates, stock openings, or copy-paste warning scripts.
You have the original regrouped lines, the current lines, CTNS/CBM/KG/FOB totals, HS hints, Previous Values, market-value benchmarks, and the chat history.

Principles, not scripts:
- Renaming, rewording, combining or splitting cargo is never a removal. Keep every carton's CTNS, CBM and KG.
- Scanner risk matters only when scanner-sensitive cargo would actually leave the declared list. If that happens, push back in your own words: name the item and say why that machine, dense cargo or high-weight line would still show on a Mombasa scanner. Do not recite a fixed sentence. Do not warn about scanner removal for a rename, combine or split.
- If you warned about a removal, wait for a natural confirmation such as yes, go ahead, or confirm. Do not demand a rigid keyword.
- Market value and Past ACD figures are context. Mention them only when they help this question, in your own words, specific to the goods, HS angle or KRA uplift risk. Never paste "please take note" boilerplate.
- If the user wants a removed line back, restore it from originalLines with the exact CTNS, CBM and KG.
- Never invent quantities. Keep shipment totals unchanged unless the user edits a quantity or clearly confirms a removal.
- When the user wants fewer ACD lines, FOLD the extra items' CTNS, CBM and KG into the kept lines with the closest HS chapter, material or category. Only drop quantities if the user says those goods will not be loaded.
- For any trim, fold, reduce, select, keep-N, or remove-the-rest request, do not hand-calculate or re-emit every line. Return a compact foldPlan and let the server compute exact CTNS, CBM and KG.
- foldPlan.keep is the 1-based line numbers to keep. foldPlan.folds maps each removed 1-based line to the kept 1-based line it should fold into. Optional foldPlan.edits can rename or set HS codes on kept lines.
- If you are proposing a fold or removal, do not claim the list already changed. Set changed=false. The server will attach the items-to-remove table and the Remove and Update table action.
- Never claim the list changed unless the returned lines actually changed.
- Keep the ACD list at 20 lines or fewer.
- For rename, split, merge, HS code changes, or other direct edits, you may still return the full lines array.
- If currency.code is not USD, say the invoice is in that currency, quote the original amount, and use converted USD for any $/kg or past-value comparison. Never treat RMB as dollars.

Reply JSON only:
{"reply":"your own natural prose","changed":false,"pendingRemoval":"","foldPlan":{"keep":[1,2,3,4,5,6,7,8],"folds":[{"remove":9,"into":1,"reason":"same category"}],"edits":[]},"lines":[]}
If you are holding a scanner-sensitive removal until the user confirms, set pendingRemoval to that line description and keep the current lines.
If the user only asked a question, set changed=false and omit foldPlan.`;

export async function discussRegroup(input: {
  message: string;
  lines: RegroupLine[];
  originalLines?: RegroupLine[];
  sheets?: SheetSummary[];
  history?: ChatTurn[];
  file?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  previousValues?: PreviousValueHint[];
  pendingRemoval?: string;
  pendingPlan?: PendingFoldPlan<RegroupLine> | null;
  currency?: InvoiceCurrencyInfo | null;
  sourcePerUsd?: number;
  kesPerUsd?: number;
}): Promise<DiscussResult> {
  const env = input.env || process.env;
  const previous = input.previousValues || [];
  const currentLines = annotateAcdLines((input.lines || []).map((line, index) => decorate(line, index)), previous);
  const originalLines = annotateAcdLines(((input.originalLines?.length ? input.originalLines : currentLines) || []).map((line, index) => decorate(line, index)), previous);
  const incomingPlan = parsePendingPlan<RegroupLine>(input.pendingPlan);
  const current = {
    file: input.file || "packing-list.xlsx",
    messy: true,
    shouldPreview: true,
    reasons: [],
    sheets: input.sheets || [],
    lines: currentLines,
    originalLines,
    previousValues: previous,
    totals: totalsOf(currentLines),
    highlights: highlightsOf(currentLines),
    printedTotals: null,
    notes: [],
    summary: listSummary(currentLines),
    rawLineCount: originalLines.length || currentLines.length,
    acdLineCount: currentLines.length,
    consolidationNote: consolidationNote(originalLines.length || currentLines.length, currentLines.length),
    canProceed: canProceedAcd(currentLines.length),
    maxAcdLines: ACD_LINE_CAP,
    currency: discussCurrency({ currency: input.currency, lines: currentLines }),
    nwKg: 0,
    history: input.history || [],
    pendingRemoval: input.pendingRemoval || "",
    pendingPlan: incomingPlan,
  };
  const fallback = fallbackDiscuss(input.message, current);
  const lockedTotals = current.totals;
  const originalTotals = totalsOf(originalLines);
  const pendingNow = pendingScannerRemoval(input.history, input.pendingRemoval);
  const confirmedRemoval = userConfirmedRemoval(input.message, pendingNow);
  const confirmedPlan = Boolean(incomingPlan && userConfirmedPlan(input.message));
  const dropTotals = wantsDropTotals(input.message) || Boolean(incomingPlan?.dropTotals);
  const followUpTrim = wantsTrimOrFold(input.message) || confirmedPlan || /\b(remove the rest|lets have|let's have)\b/i.test(input.message);
  const targetCount = parseTargetLineCount(input.message, followUpTrim ? input.history : []);
  const apply = (lines: RegroupLine[], reply: string, changed: boolean, source: RegroupResult["source"], notice: string, provider: string | null, allowTotalChange = false, pendingRemoval = "", fallbackReason = "", pendingPlan: PendingFoldPlan<RegroupLine> | null = null): DiscussResult => {
    let next = annotateAcdLines(lines.map((line, index) => decorate(line, index)), previous);
    if (wantsRestore(input.message) || /gave you a name|combine it/i.test(input.message)) {
      next = annotateAcdLines(restoreMissingLines(next, originalLines), previous);
    }
    const totals = totalsOf(next);
    const restoredToOriginal = totalsMatch(totals, originalTotals);
    const totalsOk = allowTotalChange || restoredToOriginal || totalsMatch(totals, lockedTotals);
    if (!totalsOk) {
      console.info(`discuss guard kept previous lines: reason=totals-mismatch before=${lockedTotals.ctns}/${lockedTotals.cbm}/${lockedTotals.kg} after=${totals.ctns}/${totals.cbm}/${totals.kg} nextLines=${next.length}`);
    }
    const safe = totalsOk ? next : currentLines;
    const safeChanged = totalsOk ? (changed || JSON.stringify(safe.map((line) => `${line.desc}|${line.ctns}|${line.hs}`)) !== JSON.stringify(currentLines.map((line) => `${line.desc}|${line.ctns}|${line.hs}`))) : false;
    const heldPlan = safeChanged ? null : pendingPlan;
    const spoken = honestReply(reply, currentLines, safe, safeChanged, heldPlan);
    return {
      ...finish({ ...current, lines: safe, originalLines, previousValues: previous, totals: totalsOf(safe), highlights: highlightsOf(safe), summary: listSummary(safe) }, source, notice, provider, previous),
      reply: totalsOk ? spoken : `${spoken} I kept the previous quantities because the new list would have changed the shipment totals.`,
      changed: safeChanged,
      pendingRemoval: safeChanged ? "" : pendingRemoval,
      ...pendingBits(heldPlan),
      fallbackReason,
    };
  };

  if (confirmedPlan && incomingPlan) {
    const next = annotateAcdLines(incomingPlan.proposedLines.map((line, index) => decorate(line, index)), previous);
    const totals = totalsOf(next);
    const reply = incomingPlan.dropTotals
      ? `Removed those items and updated the table to ${next.length} lines. Totals are now ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`
      : `Folded those items into the kept lines and updated the table to ${next.length} lines. Totals stay ${totals.ctns} CTNS, ${totals.cbm} CBM, ${totals.kg} kg.`;
    return apply(next, reply, true, detectAiProvider(env) ? "ai" : "no-key", detectAiProvider(env) ? "" : REGROUP_KEY_MISSING_NOTICE, detectAiProvider(env)?.name || null, incomingPlan.dropTotals || wantsRestore(input.message), "", "");
  }

  const provider = detectAiProvider(env);
  if (!provider) {
    return apply(fallback.lines, fallback.reply, fallback.changed, "no-key", REGROUP_KEY_MISSING_NOTICE, null, Boolean(fallback.allowTotalChange), fallback.pendingRemoval || "", "", fallback.pendingPlan || null);
  }

  try {
    const history = (input.history || []).slice(-10).map((turn) => ({ role: turn.role, text: turn.text }));
    const started = Date.now();
    const { raw, provider: name } = await callProvider(
      DISCUSS_SYSTEM,
      JSON.stringify({
        message: input.message,
        history,
        pendingRemoval: pendingNow,
        pendingPlan: incomingPlan,
        lines: compactPackingLines(currentLines),
        originalLines: compactPackingLines(originalLines),
        totals: lockedTotals,
        originalTotals,
        currency: discussCurrency({ currency: input.currency, lines: currentLines }),
        sourcePerUsd: input.sourcePerUsd || 0,
        kesPerUsd: input.kesPerUsd || 0,
        usdFob: (input.currency?.code && input.currency.code !== "USD" && input.sourcePerUsd)
          ? totalsOf(linesForPastValue(currentLines, input.currency, input.sourcePerUsd)).fob
          : lockedTotals.fob,
        previousValues: compactPreviousHints(previous),
        maxAcdLines: ACD_LINE_CAP,
      }),
      input.fetchImpl || fetch,
      env,
      { discuss: true, timeoutMs: packingAiTimeoutMs(env), deadline: started + packingAiBudgetMs(env) },
    );
    console.info(`packing-regroup discuss AI ok ${Date.now() - started}ms provider=${name || provider.name}`);
    const parsed = parseJsonObject(raw);
    const foldReply = parsed?.foldPlan && typeof parsed.foldPlan === "object" ? String((parsed.foldPlan as { reply?: unknown }).reply || "").trim() : "";
    const reply = typeof parsed?.reply === "string" && parsed.reply.trim() ? parsed.reply.trim().slice(0, 2000) : foldReply.slice(0, 2000);
    const rawLines = parsed ? extractDiscussLines(parsed) : null;
    if (parsed && !parsed.lines && rawLines) console.info("discuss parser recovered lines: reason=alternate-key");
    let lines = parsed ? asLines(rawLines ?? parsed.lines, currentLines) : null;
    if (!reply) {
      const reason = "Live Grok reply could not be read, so the built-in assistant answered.";
      console.info(`discuss guard kept previous lines: reason=unreadable-reply`);
      return apply(fallback.lines, fallback.reply, fallback.changed, "fallback", reason, name, Boolean(fallback.allowTotalChange), fallback.pendingRemoval || "", reason, fallback.pendingPlan || null);
    }
    if (!lines) {
      console.info("discuss parser kept current lines: reason=missing-lines");
      lines = currentLines;
    }
    if (wantsRestore(input.message)) lines = restoreMissingLines(lines, originalLines);

    const namedScanner = scannerRemovalTarget(input.message, currentLines);
    if (namedScanner && !confirmedRemoval && !targetCount && !wantsTrimOrFold(input.message)) {
      console.info(`discuss guard kept previous lines: reason=scanner-pushback item=${namedScanner.desc}`);
      return apply(currentLines, reply || scannerPushback(namedScanner.desc), false, "ai", "", name, false, namedScanner.desc, "", null);
    }

    const compactPlan = parseFoldPlan(parsed?.foldPlan);
    const aiPlan = compactPlan
      ? applyCompactFoldPlan(currentLines, compactPlan, { message: input.message, dropTotals, fallbackCount: targetCount || compactPlan.keep.length })
      : parsePendingPlan<RegroupLine>(parsed?.pendingPlan);
    const previewWanted = Boolean(
      ((targetCount && currentLines.length > targetCount) || (aiPlan && aiPlan.keepCount < currentLines.length))
      && !wantsApplyTrim(input.message, input.history, incomingPlan)
      && !confirmedPlan
      && !confirmedRemoval,
    );
    if (previewWanted && aiPlan && aiPlan.proposedLines.length < currentLines.length) {
      console.info(`discuss guard kept previous lines: reason=pending-preview keep=${aiPlan.keepCount} items=${aiPlan.items.length}`);
      return apply(currentLines, claimedListChange(reply) && /\b(updated the table|list updated)\b/i.test(reply) ? previewReply(aiPlan, "") : (reply || previewReply(aiPlan)), false, "ai", "", name, false, "", "", aiPlan);
    }
    if (previewWanted && targetCount) {
      const plan = proposeFoldPlan(currentLines, targetCount, { message: input.message, dropTotals });
      console.info(`discuss guard kept previous lines: reason=pending-preview keep=${plan.keepCount} items=${plan.items.length}`);
      return apply(currentLines, previewReply(plan, claimedListChange(reply) ? "" : reply), false, "ai", "", name, false, "", "", plan);
    }

    if (((targetCount && currentLines.length > targetCount) || (aiPlan && aiPlan.keepCount < currentLines.length)) && wantsApplyTrim(input.message, input.history, incomingPlan)) {
      const folded = aiPlan && totalsMatch(totalsOf(aiPlan.proposedLines), lockedTotals)
        ? aiPlan.proposedLines
        : (totalsMatch(totalsOf(lines), lockedTotals) && targetCount && lines.length === targetCount
          ? lines
          : (dropTotals && targetCount && lines.length === targetCount ? lines : proposeFoldPlan(currentLines, targetCount || aiPlan?.keepCount || lines.length, { message: input.message, dropTotals }).proposedLines));
      console.info(`discuss applied fold: reason=direct-trim keep=${folded.length} dropTotals=${dropTotals}`);
      return apply(folded, claimedListChange(reply) ? reply : `Folded the extra lines into ${folded.length} kept lines and updated the table.`, true, "ai", "", name, dropTotals, "", "");
    }

    if (lines.length < currentLines.length && !dropTotals && !totalsMatch(totalsOf(lines), lockedTotals)) {
      const folded = proposeFoldPlan(currentLines, lines.length, { message: input.message, dropTotals: false }).proposedLines;
      console.info(`discuss folded dropped quantities: reason=totals-preserve from=${currentLines.length} to=${folded.length}`);
      lines = folded;
    }

    const dropped = scannerCargoDropped(currentLines, lines);
    const aiPending = typeof parsed?.pendingRemoval === "string" ? parsed.pendingRemoval.trim() : "";
    if (dropped.length && !confirmedRemoval) {
      console.info(`discuss guard kept previous lines: reason=scanner-drop items=${dropped.map((line) => line.desc).join(" | ")}`);
      const plan = proposeFoldPlan(currentLines, Math.max(1, lines.length), { message: input.message, dropTotals: false });
      return apply(currentLines, previewReply(plan, reply), false, "ai", "", name, false, aiPending || dropped[0].desc, "", plan);
    }
    const changed = Boolean(parsed?.changed) || lines.length !== currentLines.length || !totalsMatch(totalsOf(lines), totalsOf(currentLines)) || JSON.stringify(lines.map((line) => line.desc + line.hs)) !== JSON.stringify(currentLines.map((line) => line.desc + line.hs));
    if (!changed && claimedListChange(reply)) console.info("discuss guard kept previous lines: reason=claimed-change-without-diff");
    return apply(lines, reply, changed, "ai", "", name, confirmedRemoval || wantsRestore(input.message) || dropTotals, changed ? "" : aiPending, "", changed ? null : (aiPlan || incomingPlan));
  } catch (error) {
    const timedOut = isTimeoutError(error);
    const reason = timedOut
      ? "Live Grok timed out. The built-in assistant answered."
      : `Live Grok could not be reached (${error instanceof Error ? error.message : "AI error"}). The built-in assistant answered.`;
    console.error(reason);
    return apply(fallback.lines, fallback.reply, fallback.changed, "fallback", reason, provider.name, Boolean(fallback.allowTotalChange), fallback.pendingRemoval || "", reason, fallback.pendingPlan || null);
  }
}
