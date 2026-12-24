import { comparisonHaystack, matchesSearchText, queryTokens } from "@/lib/acd-search";
import { nairobiToday } from "@/lib/dates";
import { calcDuty, dutyNum } from "@/lib/duty/engine";
import { packingAcdComment, suppliedComment, type PackingLine } from "@/lib/pl-acd-comment";

export type CompareLineInput = {
  lineNo?: number;
  description: string;
  hsCode: string;
  grossKg?: number | null;
  qty?: number | null;
  duty?: number | null;
  spec?: number | null;
  excRate?: number | null;
  excAmt?: number | null;
  basis?: string | null;
  originalFobUsd?: number | null;
  acdFobUsd?: number | null;
  originalDutyKes?: number | null;
  acdDutyKes?: number | null;
};

export type CompareInput = {
  id?: string;
  recordDate?: string | null;
  consignee?: string;
  clientGroup?: string;
  reference?: string;
  sourceLabel?: string;
  params?: { fx?: number; freight?: number; vat?: number; idf?: number; globalSpec?: number; mss?: number };
  lines: CompareLineInput[];
  missingDocsReason?: string;
  missingDocsBy?: string;
  scannerRiskNote?: string;
  checkNotes?: string;
  comment?: string;
  plLines?: PackingLine[];
  plTotalKg?: number | null;
  acdTotalKg?: number | null;
  noInvoice?: boolean;
};

export type AcdComparisonLine = {
  id: string;
  lineNo: number;
  description: string;
  hsCode: string;
  grossKg: number | null;
  originalFobUsd: number | null;
  originalFobPerKg: number | null;
  originalDutyKes: number | null;
  acdFobUsd: number | null;
  acdFobPerKg: number | null;
  acdDutyKes: number | null;
  reductionPct: number | null;
  advisory?: string;
  benchmarkLow?: number | null;
  benchmarkHigh?: number | null;
  benchmarkSource?: string;
  priceLinks?: string;
};

export type AcdComparison = {
  id: string;
  contentKey: string;
  recordDate: string | null;
  consignee: string;
  clientGroup: string;
  reference: string;
  searchText: string;
  originalFobUsd: number | null;
  originalDutyKes: number | null;
  acdFobUsd: number | null;
  acdDutyKes: number | null;
  fobCutUsd: number | null;
  fobCutPct: number | null;
  dutyDiffKes: number | null;
  steep: boolean;
  flagReason: string;
  sourceLabel: string;
  estimated: boolean;
  advisory: string;
  missingDocsReason: string;
  missingDocsBy: string;
  scannerRisk: boolean;
  scannerRiskNote: string;
  checkNotes: string;
  comment: string;
  lines: AcdComparisonLine[];
};

export type CompareSummary = {
  count: number;
  avgCutPct: number | null;
  originalDutyKes: number;
  acdDutyKes: number;
  dutyDiffKes: number;
  flagged: number;
};

const STEEP_CUT = 30;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function perKg(fob: number | null, kg: number | null): number | null {
  if (fob == null || kg == null || !(kg > 0)) return null;
  return round(fob / kg, 4);
}

function meaningful(description: string, hsCode: string): boolean {
  if (!description || !hsCode) return false;
  if (/^(total|subtotal|grand total|description|hs code)$/i.test(description)) return false;
  return /\d{4,}/.test(hsCode.replace(/\D/g, ""));
}

export function comparisonContentKey(input: { consignee?: string; clientGroup?: string; reference?: string; lines?: { description: string; hsCode: string }[] }): string {
  const reference = norm(input.reference || "");
  const who = norm(input.consignee || input.clientGroup || "");
  if (reference) return [who, reference].join("|");
  const lines = (input.lines || []).map((line) => `${norm(line.hsCode)}:${norm(line.description)}`).sort().join(",");
  return [who, lines].join("|");
}

/** Collapse filename punctuation, dates, and 7X40FT vs 7X40 so Cross Check and WhatsApp name the same shipment. */
export function normalizedShipmentRef(reference: string | null | undefined): string {
  return norm(String(reference || "").replace(/\.[a-z0-9]+$/i, ""))
    .replace(/\b\d{1,2} \d{1,2} \d{2,4}\b/g, " ")
    .replace(/\b(\d+)x(\d+)(?:ft)?\b/g, "$1x$2")
    .replace(/\s+/g, " ")
    .trim();
}

function lineFingerprint(lines: { description?: string; hsCode?: string; grossKg?: number | null; acdFobUsd?: number | null }[]): string {
  return lines
    .map((line) => `${norm(line.hsCode || "")}:${norm(line.description || "")}:${line.grossKg ?? ""}:${line.acdFobUsd ?? ""}`)
    .sort()
    .join("|");
}

function sameMoney(left: number | null | undefined, right: number | null | undefined): boolean {
  if (left == null && right == null) return true;
  if (left == null || right == null) return false;
  return Math.abs(left - right) < 0.01;
}

export function sameComparisonShipment(
  saved: { reference?: string; consignee?: string; clientGroup?: string; acdFobUsd?: number | null; acdDutyKes?: number | null; lines?: { description?: string; hsCode?: string; grossKg?: number | null; acdFobUsd?: number | null }[] },
  incoming: { reference?: string; consignee?: string; clientGroup?: string; acdFobUsd?: number | null; acdDutyKes?: number | null; lines?: { description?: string; hsCode?: string; grossKg?: number | null; acdFobUsd?: number | null }[] },
): boolean {
  const savedRef = normalizedShipmentRef(saved.reference);
  const incomingRef = normalizedShipmentRef(incoming.reference);
  if (savedRef && incomingRef && savedRef === incomingRef) return true;
  const savedWho = norm(saved.consignee || "");
  const incomingWho = norm(incoming.consignee || "");
  const savedClient = norm(saved.clientGroup || saved.consignee || "");
  const incomingClient = norm(incoming.clientGroup || incoming.consignee || "");
  if (!savedWho || savedWho !== incomingWho || savedClient !== incomingClient) return false;
  if (!sameMoney(saved.acdFobUsd, incoming.acdFobUsd) || !sameMoney(saved.acdDutyKes, incoming.acdDutyKes)) return false;
  const savedLines = lineFingerprint(saved.lines || []);
  const incomingLines = lineFingerprint(incoming.lines || []);
  return Boolean(savedLines && savedLines === incomingLines);
}

export function matchesComparison(row: AcdComparison, query: string): boolean {
  return matchesSearchText(comparisonHaystack(row), queryTokens(query));
}

export function summariseComparisons(rows: AcdComparison[]): CompareSummary {
  const cuts = rows.map((row) => row.fobCutPct).filter((value): value is number => value != null);
  const invoiced = rows.filter((row) => !row.estimated && row.originalDutyKes != null);
  const originalDutyKes = invoiced.reduce((sum, row) => sum + (row.originalDutyKes || 0), 0);
  const acdDutyKes = invoiced.reduce((sum, row) => sum + (row.acdDutyKes || 0), 0);
  return {
    count: rows.length,
    avgCutPct: cuts.length ? round(cuts.reduce((sum, value) => sum + value, 0) / cuts.length, 2) : null,
    originalDutyKes: round(originalDutyKes),
    acdDutyKes: round(acdDutyKes),
    dutyDiffKes: round(originalDutyKes - acdDutyKes),
    flagged: rows.filter((row) => row.steep || Boolean(row.advisory) || row.estimated).length,
  };
}

function dutyLines(lines: CompareLineInput[], side: "original" | "acd", params: CompareInput["params"]) {
  return calcDuty({
    fx: dutyNum(params?.fx) || 130,
    freight: dutyNum(params?.freight),
    vat: params?.vat == null ? 0.16 : dutyNum(params.vat),
    idf: params?.idf == null ? 0.045 : dutyNum(params.idf),
    globalSpec: dutyNum(params?.globalSpec),
    mss: params?.mss == null ? 1.5 : dutyNum(params.mss),
  }, lines.map((line) => ({
    qty: line.qty,
    gw: line.grossKg,
    fob: side === "original" ? line.originalFobUsd : line.acdFobUsd,
    duty: line.duty != null && line.duty > 1 ? line.duty / 100 : line.duty,
    spec: line.spec,
    excRate: line.excRate != null && line.excRate > 1 ? line.excRate / 100 : line.excRate,
    excAmt: line.excAmt,
    basis: line.basis,
  })));
}

export function buildComparison(input: CompareInput): AcdComparison | null {
  const kept = input.lines.filter((line) => meaningful(clean(line.description), clean(line.hsCode)));
  if (!kept.length) return null;
  const originalCalc = dutyLines(kept, "original", input.params);
  const acdCalc = dutyLines(kept, "acd", input.params);
  const lines: AcdComparisonLine[] = kept.map((line, index) => {
    const grossKg = line.grossKg == null ? null : dutyNum(line.grossKg);
    const originalFobUsd = line.originalFobUsd == null ? null : dutyNum(line.originalFobUsd);
    const acdFobUsd = line.acdFobUsd == null ? null : dutyNum(line.acdFobUsd);
    const originalDutyKes = originalFobUsd == null || !(originalFobUsd > 0) ? null : (line.originalDutyKes ?? originalCalc.lines[index]?.total ?? null);
    const acdDutyKes = line.acdDutyKes ?? acdCalc.lines[index]?.total ?? null;
    const reductionPct = originalFobUsd && originalFobUsd > 0 && acdFobUsd != null ? round(((originalFobUsd - acdFobUsd) / originalFobUsd) * 100, 2) : null;
    return {
      id: "",
      lineNo: line.lineNo || index + 1,
      description: clean(line.description),
      hsCode: clean(line.hsCode).replace(/\D/g, ""),
      grossKg,
      originalFobUsd,
      originalFobPerKg: perKg(originalFobUsd, grossKg),
      originalDutyKes: originalDutyKes == null ? null : round(originalDutyKes),
      acdFobUsd,
      acdFobPerKg: perKg(acdFobUsd, grossKg),
      acdDutyKes: acdDutyKes == null ? null : round(acdDutyKes),
      reductionPct,
    };
  });
  const estimated = lines.every((line) => line.originalFobUsd == null || !(line.originalFobUsd > 0));
  const originalFobUsd = estimated ? null : round(lines.reduce((sum, line) => sum + (line.originalFobUsd || 0), 0));
  const acdFobUsd = round(lines.reduce((sum, line) => sum + (line.acdFobUsd || 0), 0));
  const hasPacking = Boolean(input.plLines?.length) || Number(input.plTotalKg) > 0 || Boolean(clean(input.comment));
  if (!(acdFobUsd > 0) && !hasPacking) return null;
  if (!estimated && (!(originalFobUsd && originalFobUsd > 0) || Math.abs(originalFobUsd - acdFobUsd) < 0.01) && !hasPacking) return null;
  const originalDutyKes = estimated ? null : round(lines.reduce((sum, line) => sum + (line.originalDutyKes || 0), 0));
  const acdDutyKes = round(lines.reduce((sum, line) => sum + (line.acdDutyKes || 0), 0));
  const fobCutUsd = estimated || originalFobUsd == null ? null : round(originalFobUsd - acdFobUsd);
  const fobCutPct = !estimated && originalFobUsd && originalFobUsd > 0 && fobCutUsd != null ? round((fobCutUsd / originalFobUsd) * 100, 2) : null;
  const originalKg = lines.reduce((sum, line) => sum + (line.grossKg || 0), 0);
  const originalPerKg = perKg(originalFobUsd, originalKg);
  const acdPerKg = perKg(acdFobUsd, originalKg);
  const lowPerKg = originalPerKg != null && acdPerKg != null && originalPerKg > 0 && acdPerKg <= originalPerKg * 0.7;
  const steep = (fobCutPct != null && fobCutPct >= STEEP_CUT) || lowPerKg;
  const flagReason = steep
    ? [fobCutPct != null && fobCutPct >= STEEP_CUT ? `FOB cut ${fobCutPct}%` : "", lowPerKg ? "ACD FOB/kg is unusually low" : ""].filter(Boolean).join(". ")
    : "";
  const consignee = clean(input.consignee);
  const clientGroup = clean(input.clientGroup) || consignee;
  const reference = clean(input.reference);
  const contentKey = comparisonContentKey({ consignee, clientGroup, reference, lines });
  const id = clean(input.id) || `CMP-${contentKey}`.slice(0, 180);
  const comment = clean(input.comment) || packingAcdComment({
    plLines: input.plLines,
    acdLines: lines.map((line) => ({ description: line.description, grossKg: line.grossKg })),
    plTotalKg: input.plTotalKg,
    acdTotalKg: input.acdTotalKg,
    noInvoice: Boolean(input.noInvoice) || estimated,
  });
  return {
    id,
    contentKey,
    recordDate: /^\d{4}-\d{2}-\d{2}$/.test(clean(input.recordDate)) ? clean(input.recordDate) : nairobiToday(),
    consignee,
    clientGroup,
    reference,
    searchText: [consignee, clientGroup, reference, comment, ...lines.map((line) => `${line.description} ${line.hsCode}`)].join(" ").toLowerCase(),
    originalFobUsd,
    originalDutyKes,
    acdFobUsd,
    acdDutyKes,
    fobCutUsd,
    fobCutPct,
    dutyDiffKes: estimated || originalDutyKes == null ? null : round(originalDutyKes - acdDutyKes),
    steep,
    flagReason: estimated ? "No invoice / estimated" : flagReason,
    sourceLabel: clean(input.sourceLabel),
    estimated,
    advisory: "",
    missingDocsReason: clean(input.missingDocsReason),
    missingDocsBy: clean(input.missingDocsBy),
    scannerRisk: Boolean(clean(input.scannerRiskNote)),
    scannerRiskNote: clean(input.scannerRiskNote),
    checkNotes: clean(input.checkNotes),
    comment,
    lines: lines.map((line) => ({ ...line, id: `${id}-${line.lineNo}`, advisory: "", benchmarkLow: null, benchmarkHigh: null, benchmarkSource: "", priceLinks: "" })),
  };
}

type JobLine = {
  desc?: string;
  hs?: string;
  qty?: number | string | null;
  gw?: number | string | null;
  fob?: number | string | null;
  invoice_fob?: number | string | null;
  duty?: number | string | null;
  spec?: number | string | null;
  exc_rate?: number | string | null;
  exc_amt?: number | string | null;
  basis?: string | null;
};

export function comparisonFromDutyJob(job: {
  id?: string;
  clientKey?: string;
  header?: { consignee?: string; bl?: string; invoice?: string; containers?: string; date?: string; idf_no?: string };
  params?: { fx?: number; freight?: number; vat?: number; idf?: number; global_spec?: number; mss?: number };
  lines?: JobLine[];
}, sourceLabel = "ERP Duty Calculator"): AcdComparison | null {
  const header = job.header || {};
  const reference = [clean(header.bl) || clean(header.invoice) || clean(header.idf_no), clean(header.containers)].filter(Boolean).join(" ");
  const lines = (job.lines || []).flatMap((line, index) => {
    const original = dutyNum(line.invoice_fob);
    const acd = dutyNum(line.fob);
    if (!(acd > 0) && !(original > 0)) return [];
    return [{
      lineNo: index + 1,
      description: clean(line.desc),
      hsCode: clean(line.hs),
      grossKg: dutyNum(line.gw) || null,
      qty: dutyNum(line.qty) || null,
      duty: line.duty == null ? null : dutyNum(line.duty),
      spec: line.spec == null ? null : dutyNum(line.spec),
      excRate: line.exc_rate == null ? null : dutyNum(line.exc_rate),
      excAmt: line.exc_amt == null ? null : dutyNum(line.exc_amt),
      basis: line.basis || null,
      originalFobUsd: original > 0 ? original : null,
      acdFobUsd: acd,
    }];
  });
  return buildComparison({
    recordDate: clean(header.date) || null,
    consignee: clean(header.consignee),
    clientGroup: clean(job.clientKey) || clean(header.consignee),
    reference: reference || clean(job.id),
    sourceLabel,
    params: { fx: job.params?.fx, freight: job.params?.freight, vat: job.params?.vat, idf: job.params?.idf, globalSpec: job.params?.global_spec, mss: job.params?.mss },
    lines,
  });
}

function fileStem(name: string): string {
  return clean(name).replace(/\.[^.]+$/, "");
}

function consigneeFromFile(name: string): string {
  const part = fileStem(name).split(/[^A-Za-z0-9]+/).find((item) => /[A-Za-z]/.test(item) && !/^\d/.test(item) && !/^\d+x\d+/i.test(item));
  return part ? part.toUpperCase() : "";
}

export function comparisonFromCrossCheck(report: {
  file?: string;
  header?: { consignee?: string; bl?: string; invoice?: string; containers?: string };
  params?: { fx?: number; freight?: number; vat?: number; idf?: number; global_spec?: number; mss?: number };
  lines?: { no?: number; desc?: string; hs?: string; inputs?: JobLine; cells?: { key: string; sheet?: number; app?: number }[] }[];
}, original?: { header?: { consignee?: string; bl?: string; invoice?: string; containers?: string }; lines?: JobLine[]; packingLines?: JobLine[]; missingDocsReason?: string; missingDocsBy?: string; scannerRiskNote?: string; checkNotes?: string; noInvoice?: boolean } | null, sourceLabel = "ERP Cross Check ACD"): AcdComparison | null {
  const header = report.header || original?.header || {};
  const originals = original?.lines || [];
  const packing = original?.packingLines || [];
  const lines = (report.lines || []).flatMap((line, index) => {
    const source = originals[index] || originals.find((item) => clean(item.hs).replace(/\D/g, "") === clean(line.hs).replace(/\D/g, "") && norm(clean(item.desc)) === norm(clean(line.desc)));
    const invoice = original?.noInvoice ? 0 : (source ? dutyNum(source.invoice_fob) : 0);
    const printedFob = line.cells?.find((cell) => cell.key === "fob");
    const acd = dutyNum(line.inputs?.fob) || dutyNum(printedFob?.sheet ?? printedFob?.app);
    if (!(acd > 0) && !(invoice > 0) && !packing.length) return [];
    const dutyCell = line.cells?.find((cell) => cell.key === "total");
    return [{
      lineNo: line.no || index + 1,
      description: clean(line.desc),
      hsCode: clean(line.hs),
      grossKg: dutyNum(line.inputs?.gw) || null,
      qty: dutyNum(line.inputs?.qty) || null,
      duty: line.inputs?.duty == null ? null : dutyNum(line.inputs.duty),
      spec: line.inputs?.spec == null ? null : dutyNum(line.inputs.spec),
      excRate: line.inputs?.exc_rate == null ? null : dutyNum(line.inputs.exc_rate),
      excAmt: line.inputs?.exc_amt == null ? null : dutyNum(line.inputs.exc_amt),
      basis: line.inputs?.basis || null,
      originalFobUsd: invoice > 0 ? invoice : null,
      acdFobUsd: acd,
      acdDutyKes: dutyCell?.sheet ?? dutyCell?.app ?? null,
    }];
  });
  return buildComparison({
    consignee: clean(header.consignee) || clean(original?.header?.consignee) || consigneeFromFile(report.file || ""),
    clientGroup: clean(header.consignee) || consigneeFromFile(report.file || ""),
    reference: [clean(header.bl) || clean(header.invoice), clean(header.containers)].filter(Boolean).join(" ") || fileStem(report.file || ""),
    sourceLabel,
    params: { fx: report.params?.fx, freight: report.params?.freight, vat: report.params?.vat, idf: report.params?.idf, globalSpec: report.params?.global_spec, mss: report.params?.mss },
    lines,
    missingDocsReason: original?.missingDocsReason,
    missingDocsBy: original?.missingDocsBy,
    scannerRiskNote: original?.scannerRiskNote,
    checkNotes: original?.checkNotes,
    plLines: (original?.packingLines || []).map((line) => ({ description: clean(line.desc), grossKg: dutyNum(line.gw) || null })),
    noInvoice: Boolean(original?.noInvoice) || originals.every((line) => !(dutyNum(line.invoice_fob) > 0)),
  });
}

export function comparisonsFromImport(payload: unknown): CompareInput[] {
  const rows = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { comparisons?: unknown }).comparisons)
      ? (payload as { comparisons: unknown[] }).comparisons
      : [];
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const lines = Array.isArray(row.lines) ? row.lines : [];
    return [{
      recordDate: clean(row.recordDate || row.date) || null,
      consignee: clean(row.consignee),
      clientGroup: clean(row.clientGroup || row.client),
      reference: clean(row.reference),
      sourceLabel: clean(row.sourceLabel) || "JSON import",
      comment: suppliedComment(row),
      plTotalKg: row.plTotalKg == null && row.packingTotalKg == null ? null : dutyNum(row.plTotalKg ?? row.packingTotalKg),
      acdTotalKg: row.acdTotalKg == null ? null : dutyNum(row.acdTotalKg),
      noInvoice: row.noInvoice === true || row.estimated === true,
      plLines: packingLines(row.plLines || row.packingListLines || row.packingLines),
      lines: lines.flatMap((line) => {
        if (!line || typeof line !== "object") return [];
        const itemLine = line as Record<string, unknown>;
        return [{
          description: clean(itemLine.description || itemLine.desc),
          hsCode: clean(itemLine.hsCode || itemLine.hs),
          grossKg: itemLine.grossKg == null && itemLine.gw == null ? null : dutyNum(itemLine.grossKg ?? itemLine.gw),
          originalFobUsd: itemLine.originalFobUsd == null ? null : dutyNum(itemLine.originalFobUsd),
          acdFobUsd: itemLine.acdFobUsd == null ? null : dutyNum(itemLine.acdFobUsd),
          originalDutyKes: itemLine.originalDutyKes == null ? null : dutyNum(itemLine.originalDutyKes),
          acdDutyKes: itemLine.acdDutyKes == null ? null : dutyNum(itemLine.acdDutyKes),
          duty: itemLine.duty == null ? null : dutyNum(itemLine.duty),
        }];
      }),
    }];
  });
}

function packingLines(value: unknown): PackingLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((line) => {
    if (!line || typeof line !== "object") return [];
    const item = line as Record<string, unknown>;
    const description = clean(item.description || item.desc);
    if (!description) return [];
    return [{
      description,
      grossKg: item.grossKg == null && item.gw == null ? null : dutyNum(item.grossKg ?? item.gw),
      undeclared: item.undeclared === true || /不报|not declared|undeclared/i.test(description),
    }];
  });
}

export function comparisonsFromCsv(text: string): CompareInput[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((cell) => cell.trim());
  const groups = new Map<string, CompareInput>();
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const record = Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ""]));
    const reference = clean(record.reference);
    const key = `${clean(record.consignee)}|${reference}`;
    const group = groups.get(key) || {
      recordDate: clean(record.date) || null,
      consignee: clean(record.consignee),
      clientGroup: clean(record.client || record.client_group),
      reference,
      sourceLabel: "CSV import",
      comment: clean(record.comment || record.pl_comment),
      lines: [],
    };
    group.lines.push({
      description: clean(record.description),
      hsCode: clean(record.hs_code || record.hs),
      grossKg: record.gross_kg ? dutyNum(record.gross_kg) : null,
      originalFobUsd: record.original_fob_usd ? dutyNum(record.original_fob_usd) : null,
      acdFobUsd: record.acd_fob_usd ? dutyNum(record.acd_fob_usd) : null,
      originalDutyKes: record.original_duty_kes ? dutyNum(record.original_duty_kes) : null,
      acdDutyKes: record.acd_duty_kes ? dutyNum(record.acd_duty_kes) : null,
    });
    groups.set(key, group);
  }
  return [...groups.values()];
}
