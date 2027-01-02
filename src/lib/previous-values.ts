import { searchPreviousRows } from "@/lib/acd-search";

export type PreviousKind = "ACD" | "IDF";

export type PreviousRow = {
  rowId: string;
  kind: PreviousKind;
  recordDate: string | null;
  clientGroup: string;
  reference: string;
  description: string;
  searchText: string;
  hsCode: string;
  importDutyPct: number | null;
  excisePct: number | null;
  vatPct: number | null;
  qty: number | null;
  grossKg: number | null;
  netKg: number | null;
  fobUsd: number | null;
  fobPerKgUsd: number | null;
  customsValueUsd: number | null;
  lineTaxesKes: number | null;
  templatePayableKes: number | null;
  containers: string;
  sourceLabel: string;
  valuesFlag: string;
  correctedHs: string;
  correctedDutyPct: number | null;
  note: string;
  consignee: string;
  supplier: string;
  idfNo: string;
};

export type PreviousSummary = {
  count: number;
  priced: number;
  minPerKg: number | null;
  avgPerKg: number | null;
  maxPerKg: number | null;
  commonHs: string;
  commonDuty: string;
  from: string;
  to: string;
};

const num = (value: string | undefined): number | null => {
  const text = (value || "").trim();
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};

const text = (value: string | undefined) => (value || "").trim();

function fileName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || "";
}

/** Quoted CSV. Blank lines are dropped. */
export function parseCsv(input: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((line) => line.some((item) => item.trim()));
  if (!header) return [];
  return body.map((line) => Object.fromEntries(header.map((name, index) => [name.trim(), line[index] ?? ""])));
}

export function acdRow(record: Record<string, string>): PreviousRow | null {
  const rowId = text(record.row_id);
  if (!rowId) return null;
  const reference = text(record.reference);
  const source = fileName(record.source_file || "");
  return {
    rowId,
    kind: "ACD",
    recordDate: text(record.date) || null,
    clientGroup: text(record.client_group),
    reference,
    description: text(record.description),
    searchText: text(record.search_text) || text(record.description).toLowerCase(),
    hsCode: text(record.hs_code),
    importDutyPct: num(record.import_duty_pct),
    excisePct: num(record.excise_pct),
    vatPct: num(record.vat_pct),
    qty: num(record.qty),
    grossKg: num(record.gross_weight_kg),
    netKg: num(record.net_weight_kg),
    fobUsd: num(record.fob_usd),
    fobPerKgUsd: num(record.fob_per_kg_usd),
    customsValueUsd: num(record.customs_value_usd),
    lineTaxesKes: num(record.line_total_taxes_kes),
    templatePayableKes: num(record.template_total_payable_kes),
    containers: [text(record.containers), text(record.container_size_ft) ? `${text(record.container_size_ft)}ft` : ""].filter(Boolean).join(" x "),
    sourceLabel: [reference, source].filter(Boolean).join(" / "),
    valuesFlag: text(record.values_flag),
    correctedHs: text(record.corrected_hs),
    correctedDutyPct: num(record.corrected_duty_pct),
    note: text(record.note),
    consignee: text(record.consignee || record.consignee_name || record.consigneename),
    supplier: text(record.supplier),
    idfNo: text(record.idf_no),
  };
}

export function idfRow(record: Record<string, string>): PreviousRow | null {
  const rowId = text(record.idf_row_id);
  if (!rowId) return null;
  const source = fileName(record.source_file || "");
  return {
    rowId,
    kind: "IDF",
    recordDate: text(record.date) || null,
    clientGroup: text(record.client_group),
    reference: text(record.idf_no),
    description: text(record.description),
    searchText: text(record.search_text) || text(record.description).toLowerCase(),
    hsCode: text(record.hs_code),
    importDutyPct: null,
    excisePct: null,
    vatPct: null,
    qty: num(record.qty),
    grossKg: null,
    netKg: num(record.net_weight_kg),
    fobUsd: num(record.fob_usd),
    fobPerKgUsd: num(record.fob_per_kg_usd),
    customsValueUsd: null,
    lineTaxesKes: null,
    templatePayableKes: null,
    containers: "",
    sourceLabel: [text(record.idf_no), source].filter(Boolean).join(" / "),
    valuesFlag: text(record.values_flag),
    correctedHs: text(record.corrected_hs),
    correctedDutyPct: null,
    note: text(record.note),
    consignee: text(record.consignee || record.consignee_name || record.consigneename),
    supplier: text(record.supplier),
    idfNo: text(record.idf_no),
  };
}

const GENERIC_SOURCE = /^(acd|duty|idf|mix|replace|packinglist|template|xlsx|pdf|csv)$/i;

/** Consignee stored on the row, or the leading name in the reference or source file. */
export function displayConsignee(row: Pick<PreviousRow, "consignee" | "reference" | "sourceLabel">): string {
  const stored = row.consignee.trim();
  if (stored) return stored;
  const source = `${row.reference} ${row.sourceLabel}`.replace(/\.[a-z0-9]+$/gi, " ");
  const parts = source.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = parts.find((part) => /[A-Za-z]/.test(part) && !GENERIC_SOURCE.test(part) && !/^\d/.test(part) && !/^\d+x\d+/i.test(part));
  return name ? name.toUpperCase() : "";
}

/** Every meaningful word must match. Container sizes are ignored only when the full query matches nothing. */
export function matchesPreviousQuery(row: PreviousRow, query: string): boolean {
  return searchPreviousRows([row], query).rows.length > 0;
}

export function summarisePrevious(rows: PreviousRow[]): PreviousSummary {
  const priced = rows.filter((row) => row.valuesFlag !== "not_reliable" && row.fobPerKgUsd != null && row.fobPerKgUsd > 0).map((row) => row.fobPerKgUsd as number);
  const dates = rows.map((row) => row.recordDate || "").filter(Boolean).sort();
  const hsVotes = new Map<string, number>();
  const dutyVotes = new Map<string, number>();
  for (const row of rows) {
    const hs = row.correctedHs || row.hsCode;
    if (!hs) continue;
    hsVotes.set(hs, (hsVotes.get(hs) || 0) + 1);
  }
  const commonHs = [...hsVotes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "—";
  for (const row of rows) {
    if ((row.correctedHs || row.hsCode) !== commonHs) continue;
    const duty = row.correctedDutyPct ?? row.importDutyPct;
    if (duty == null) continue;
    const key = String(duty);
    dutyVotes.set(key, (dutyVotes.get(key) || 0) + 1);
  }
  const commonDuty = [...dutyVotes.entries()].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]))[0]?.[0];
  const round = (value: number) => Math.round(value * 10000) / 10000;
  return {
    count: rows.length,
    priced: priced.length,
    minPerKg: priced.length ? round(Math.min(...priced)) : null,
    avgPerKg: priced.length ? round(priced.reduce((sum, value) => sum + value, 0) / priced.length) : null,
    maxPerKg: priced.length ? round(Math.max(...priced)) : null,
    commonHs,
    commonDuty: commonDuty == null ? "—" : `${commonDuty}%`,
    from: dates[0] || "—",
    to: dates[dates.length - 1] || "—",
  };
}

export const PREVIOUS_SORTS = ["date", "client", "description", "hs", "duty", "excise", "vat", "qty", "kg", "fob", "perKg", "customs", "taxes", "payable", "containers"] as const;
export type PreviousSort = (typeof PREVIOUS_SORTS)[number];

export function sortPrevious(rows: PreviousRow[], sort: PreviousSort, dir: "asc" | "desc"): PreviousRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const value = (row: PreviousRow): string | number => {
    if (sort === "date") return row.recordDate || "";
    if (sort === "client") return row.clientGroup;
    if (sort === "description") return row.description.toLowerCase();
    if (sort === "hs") return row.hsCode;
    if (sort === "duty") return row.importDutyPct ?? -1;
    if (sort === "excise") return row.excisePct ?? -1;
    if (sort === "vat") return row.vatPct ?? -1;
    if (sort === "qty") return row.qty ?? -1;
    if (sort === "kg") return row.grossKg ?? row.netKg ?? -1;
    if (sort === "fob") return row.fobUsd ?? -1;
    if (sort === "perKg") return row.fobPerKgUsd ?? -1;
    if (sort === "customs") return row.customsValueUsd ?? -1;
    if (sort === "taxes") return row.lineTaxesKes ?? -1;
    if (sort === "payable") return row.templatePayableKes ?? -1;
    return row.containers;
  };
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const compared = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
    return compared * sign || a.rowId.localeCompare(b.rowId);
  });
}

export function parsePreviousSort(value: string | undefined): PreviousSort {
  return PREVIOUS_SORTS.includes(value as PreviousSort) ? (value as PreviousSort) : "date";
}

function normalizedText(value: string | null | undefined): string {
  return (value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Same shipment line even when the filename or row id differs. */
export function previousContentKey(row: Pick<PreviousRow, "kind" | "hsCode" | "description" | "reference" | "idfNo" | "fobUsd" | "grossKg" | "netKg" | "importDutyPct">): string {
  const kind = row.kind === "IDF" ? "IDF" : "ACD";
  const hs = (row.hsCode || "").replace(/\D/g, "");
  const description = normalizedText(row.description);
  const reference = normalizedText(row.reference || row.idfNo);
  if (reference) return [kind, hs, description, reference].join("|");
  const kg = row.grossKg ?? row.netKg ?? "";
  return [kind, hs, description, row.fobUsd ?? "", kg, row.importDutyPct ?? ""].join("|");
}
