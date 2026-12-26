import { nairobiToday } from "@/lib/dates";
import { calcDuty, dutyNum } from "@/lib/duty/engine";
import type { PreviousRow } from "@/lib/previous-values";

type JobLine = {
  desc?: string;
  hs?: string;
  qty?: number | string | null;
  gw?: number | string | null;
  fob?: number | string | null;
  duty?: number | string | null;
  spec?: number | string | null;
  exc_rate?: number | string | null;
  excRate?: number | string | null;
  exc_amt?: number | string | null;
  excAmt?: number | string | null;
  basis?: string | null;
};

type JobLike = {
  id?: string;
  header?: { consignee?: string; supplier?: string; bl?: string; containers?: string; invoice?: string; idf_no?: string; date?: string };
  params?: { fx?: number; freight?: number; vat?: number; idf?: number; global_spec?: number; globalSpec?: number; mss?: number };
  lines?: JobLine[];
  clientKey?: string;
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function isoDay(value: unknown): string | null {
  const text = clean(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!dmy) return null;
  return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
}

function meaningful(desc: string, hs: string): boolean {
  const text = desc.toLowerCase();
  if (!desc || !hs) return false;
  if (/^(total|subtotal|grand total|description|hs code)$/i.test(desc)) return false;
  if (text.includes("subtotal") || text.includes("grand total")) return false;
  return /\d{4,}/.test(hs.replace(/\D/g, ""));
}

function pct(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = dutyNum(value);
  if (!Number.isFinite(n)) return null;
  return n <= 1 ? Math.round(n * 10000) / 100 : n;
}

function searchText(parts: Array<string | null | undefined>): string {
  return parts.map((part) => clean(part)).filter(Boolean).join(" ").toLowerCase();
}

function baseRow(partial: Partial<PreviousRow> & Pick<PreviousRow, "rowId" | "kind" | "description" | "hsCode">): PreviousRow {
  const row: PreviousRow = {
    rowId: partial.rowId,
    kind: partial.kind,
    recordDate: partial.recordDate ?? nairobiToday(),
    clientGroup: partial.clientGroup || "",
    reference: partial.reference || "",
    description: partial.description,
    searchText: "",
    hsCode: partial.hsCode,
    importDutyPct: partial.importDutyPct ?? null,
    excisePct: partial.excisePct ?? null,
    vatPct: partial.vatPct ?? null,
    qty: partial.qty ?? null,
    grossKg: partial.grossKg ?? null,
    netKg: partial.netKg ?? null,
    fobUsd: partial.fobUsd ?? null,
    fobPerKgUsd: partial.fobPerKgUsd ?? null,
    customsValueUsd: partial.customsValueUsd ?? null,
    lineTaxesKes: partial.lineTaxesKes ?? null,
    templatePayableKes: partial.templatePayableKes ?? null,
    containers: partial.containers || "",
    sourceLabel: partial.sourceLabel || "",
    valuesFlag: "",
    correctedHs: "",
    correctedDutyPct: null,
    note: partial.note || "",
    consignee: partial.consignee || "",
    supplier: partial.supplier || "",
    idfNo: partial.idfNo || "",
  };
  row.searchText = searchText([row.description, row.hsCode, row.reference, row.consignee, row.supplier, row.clientGroup, row.idfNo]);
  return row;
}

function perKg(fob: number | null, kg: number | null): number | null {
  if (fob == null || kg == null || !(kg > 0)) return null;
  return Math.round((fob / kg) * 10000) / 10000;
}

export function rowsFromDutyJob(job: JobLike, sourceLabel = "ERP Duty Calculator"): PreviousRow[] {
  const header = job.header || {};
  const params = job.params || {};
  const lines = job.lines || [];
  const calc = calcDuty({
    fx: dutyNum(params.fx) || 130,
    freight: dutyNum(params.freight),
    vat: dutyNum(params.vat) || 0.16,
    idf: dutyNum(params.idf) || 0.045,
    globalSpec: dutyNum(params.global_spec ?? params.globalSpec),
    mss: dutyNum(params.mss) || 1.5,
  }, lines.map((line) => ({
    qty: line.qty,
    gw: line.gw,
    fob: line.fob,
    duty: line.duty,
    spec: line.spec,
    excRate: line.exc_rate ?? line.excRate,
    excAmt: line.exc_amt ?? line.excAmt,
    basis: line.basis,
  })));
  const jobId = clean(job.id) || "unsaved";
  const reference = clean(header.bl) || clean(header.invoice) || jobId;
  const consignee = clean(header.consignee);
  const supplier = clean(header.supplier);
  return lines.flatMap((line, index) => {
    const description = clean(line.desc);
    const hsCode = clean(line.hs).replace(/\D/g, "");
    if (!meaningful(description, hsCode)) return [];
    const result = calc.lines[index];
    const grossKg = dutyNum(line.gw) || null;
    const fobUsd = result ? result.fob : (dutyNum(line.fob) || null);
    return [baseRow({
      rowId: `ERP-ACD-${jobId}-${index + 1}-${hsCode}`,
      kind: "ACD",
      recordDate: isoDay(header.date) || nairobiToday(),
      clientGroup: clean(job.clientKey) || consignee,
      reference,
      description,
      hsCode,
      importDutyPct: pct(line.duty),
      excisePct: pct(line.exc_rate ?? line.excRate),
      vatPct: pct(params.vat),
      qty: dutyNum(line.qty) || null,
      grossKg,
      netKg: null,
      fobUsd,
      fobPerKgUsd: perKg(fobUsd, grossKg),
      customsValueUsd: result ? result.cvUsd : null,
      lineTaxesKes: result ? result.total : null,
      templatePayableKes: calc.totals.total,
      containers: clean(header.containers),
      sourceLabel,
      consignee,
      supplier,
      idfNo: clean(header.idf_no),
    })];
  });
}

export function rowsFromCrossCheck(report: {
  file?: string;
  header?: { consignee?: string; supplier?: string; bl?: string; containers?: string; invoice?: string };
  params?: { vat?: number };
  sheet_total?: number | null;
  lines?: { no?: number; desc?: string; hs?: string; inputs?: JobLine; cells?: { key: string; sheet?: number; app?: number }[] }[];
}): PreviousRow[] {
  const header = report.header || {};
  const reference = clean(header.bl) || clean(header.invoice) || clean(report.file).replace(/\.[^.]+$/, "") || "cross-check";
  const consignee = clean(header.consignee);
  return (report.lines || []).flatMap((line, index) => {
    const description = clean(line.desc);
    const hsCode = clean(line.hs).replace(/\D/g, "");
    if (!meaningful(description, hsCode)) return [];
    const inputs = line.inputs || {};
    const cell = (key: string) => line.cells?.find((item) => item.key === key)?.sheet ?? line.cells?.find((item) => item.key === key)?.app ?? null;
    const grossKg = dutyNum(inputs.gw) || null;
    const fobUsd = cell("fob") ?? (dutyNum(inputs.fob) || null);
    const lineNo = line.no || index + 1;
    return [baseRow({
      rowId: `ERP-CC-${reference}-${lineNo}-${hsCode}`,
      kind: "ACD",
      clientGroup: consignee,
      reference,
      description,
      hsCode,
      importDutyPct: pct(inputs.duty),
      excisePct: pct(inputs.exc_rate),
      vatPct: pct(report.params?.vat),
      qty: dutyNum(inputs.qty) || null,
      grossKg,
      fobUsd,
      fobPerKgUsd: perKg(fobUsd, grossKg),
      customsValueUsd: cell("cv_usd"),
      lineTaxesKes: cell("total"),
      templatePayableKes: report.sheet_total ?? null,
      containers: clean(header.containers),
      sourceLabel: "ERP Cross Check ACD",
      consignee,
      supplier: clean(header.supplier),
    })];
  });
}

export function rowsFromIdf(report: {
  idf?: { idf_no?: string; importer?: string; seller?: string };
  idfNo?: string;
  items?: { no?: number; desc?: string; hs?: string; qty?: number; net?: number; fob?: number }[];
  lines?: { desc?: string; hs?: string; qty?: number; gw?: number; fob?: number }[];
}): PreviousRow[] {
  const idfNo = clean(report.idf?.idf_no) || clean(report.idfNo);
  const consignee = clean(report.idf?.importer);
  const supplier = clean(report.idf?.seller);
  const items = report.items?.length
    ? report.items
    : (report.lines || []).map((line, index) => ({ no: index + 1, desc: line.desc, hs: line.hs, qty: line.qty, net: line.gw, fob: line.fob }));
  return items.flatMap((item, index) => {
    const hsCode = clean(item.hs).replace(/\D/g, "");
    const description = clean(item.desc) || (hsCode ? `HS ${hsCode}` : "");
    if (!meaningful(description, hsCode)) return [];
    const netKg = item.net == null ? null : dutyNum(item.net);
    const fobUsd = item.fob == null ? null : dutyNum(item.fob);
    const lineNo = item.no || index + 1;
    return [baseRow({
      rowId: `ERP-IDF-${idfNo || "IDF"}-${lineNo}-${hsCode}`,
      kind: "IDF",
      clientGroup: consignee,
      reference: idfNo,
      description,
      hsCode,
      qty: item.qty == null ? null : dutyNum(item.qty),
      netKg,
      fobUsd,
      fobPerKgUsd: perKg(fobUsd, netKg),
      sourceLabel: "ERP Confirm IDF Duty",
      consignee,
      supplier,
      idfNo,
    })];
  });
}

export function rowsFromJson(payload: unknown): PreviousRow[] {
  const rows = Array.isArray(payload) ? payload : (payload && typeof payload === "object" && Array.isArray((payload as { rows?: unknown }).rows) ? (payload as { rows: unknown[] }).rows : []);
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const rowId = clean(row.rowId || row.row_id || row.idf_row_id);
    const description = clean(row.description);
    const hsCode = clean(row.hsCode || row.hs_code);
    if (!rowId || !meaningful(description, hsCode)) return [];
    const kind = clean(row.kind).toUpperCase() === "IDF" ? "IDF" : "ACD";
    return [baseRow({
      rowId,
      kind,
      recordDate: isoDay(row.recordDate || row.date),
      clientGroup: clean(row.clientGroup || row.client_group),
      reference: clean(row.reference || row.idf_no),
      description,
      hsCode,
      importDutyPct: row.importDutyPct == null && row.import_duty_pct == null ? null : dutyNum(row.importDutyPct ?? row.import_duty_pct),
      excisePct: row.excisePct == null && row.excise_pct == null ? null : dutyNum(row.excisePct ?? row.excise_pct),
      vatPct: row.vatPct == null && row.vat_pct == null ? null : dutyNum(row.vatPct ?? row.vat_pct),
      qty: row.qty == null ? null : dutyNum(row.qty),
      grossKg: row.grossKg == null && row.gross_weight_kg == null ? null : dutyNum(row.grossKg ?? row.gross_weight_kg),
      netKg: row.netKg == null && row.net_weight_kg == null ? null : dutyNum(row.netKg ?? row.net_weight_kg),
      fobUsd: row.fobUsd == null && row.fob_usd == null ? null : dutyNum(row.fobUsd ?? row.fob_usd),
      fobPerKgUsd: row.fobPerKgUsd == null && row.fob_per_kg_usd == null ? null : dutyNum(row.fobPerKgUsd ?? row.fob_per_kg_usd),
      customsValueUsd: row.customsValueUsd == null && row.customs_value_usd == null ? null : dutyNum(row.customsValueUsd ?? row.customs_value_usd),
      lineTaxesKes: row.lineTaxesKes == null && row.line_total_taxes_kes == null ? null : dutyNum(row.lineTaxesKes ?? row.line_total_taxes_kes),
      templatePayableKes: row.templatePayableKes == null && row.template_total_payable_kes == null ? null : dutyNum(row.templatePayableKes ?? row.template_total_payable_kes),
      containers: clean(row.containers),
      sourceLabel: clean(row.sourceLabel || row.source_label) || "JSON import",
      consignee: clean(row.consignee || row.consigneeName || row.consignee_name),
      supplier: clean(row.supplier),
      idfNo: clean(row.idfNo || row.idf_no),
      note: clean(row.note),
    })];
  });
}
