import { prisma } from "@/lib/prisma";
import { isoDate } from "@/lib/dates";
import { acdRow, idfRow, parseCsv, previousContentKey, type PreviousKind, type PreviousRow } from "@/lib/previous-values";
import { hsDescriptionMismatches } from "@/server/hs-mismatch";

export type PreviousSaveResult = {
  saved: number;
  skippedMismatch: number;
  skippedDuplicate: number;
};

function fromDb(row: {
  rowId: string;
  kind: string;
  recordDate: Date | null;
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
}): PreviousRow {
  return {
    ...row,
    kind: row.kind === "IDF" ? "IDF" : "ACD",
    recordDate: isoDate(row.recordDate),
  };
}

export async function loadPrevious(kind: PreviousKind): Promise<PreviousRow[]> {
  const rows = await prisma.previousValue.findMany({ where: { kind }, orderBy: [{ recordDate: "desc" }, { rowId: "asc" }] });
  return rows.map(fromDb);
}

export async function savePreviousRows(rows: PreviousRow[], options?: { keepExisting?: boolean }): Promise<PreviousSaveResult> {
  const result: PreviousSaveResult = { saved: 0, skippedMismatch: 0, skippedDuplicate: 0 };
  if (!rows.length) return result;
  const mismatches = await hsDescriptionMismatches(rows);
  const accepted: PreviousRow[] = [];
  rows.forEach((row, index) => {
    if (mismatches[index]) result.skippedMismatch += 1;
    else accepted.push(row);
  });
  if (!accepted.length) return result;

  const existing = await prisma.previousValue.findMany({
    select: {
      rowId: true,
      kind: true,
      hsCode: true,
      description: true,
      reference: true,
      idfNo: true,
      fobUsd: true,
      grossKg: true,
      netKg: true,
      importDutyPct: true,
    },
  });
  const seenKeys = new Map<string, string>();
  for (const row of existing) seenKeys.set(previousContentKey({ ...row, kind: row.kind === "IDF" ? "IDF" : "ACD" }), row.rowId);

  const existingIds = new Set(existing.map((row) => row.rowId));
  const write: PreviousRow[] = [];
  for (const row of accepted) {
    if (options?.keepExisting && existingIds.has(row.rowId)) {
      result.skippedDuplicate += 1;
      continue;
    }
    const key = previousContentKey(row);
    const owner = seenKeys.get(key);
    if (owner && owner !== row.rowId) {
      result.skippedDuplicate += 1;
      continue;
    }
    seenKeys.set(key, row.rowId);
    const queued = write.findIndex((item) => item.rowId === row.rowId);
    if (queued >= 0) write[queued] = row;
    else write.push(row);
  }

  const chunkSize = 40;
  for (let index = 0; index < write.length; index += chunkSize) {
    const chunk = write.slice(index, index + chunkSize);
    await prisma.$transaction(chunk.map((row) => {
      const record = {
        rowId: row.rowId,
        kind: row.kind,
        recordDate: row.recordDate ? new Date(`${row.recordDate}T12:00:00.000Z`) : null,
        clientGroup: row.clientGroup,
        reference: row.reference,
        description: row.description,
        searchText: row.searchText,
        hsCode: row.hsCode,
        importDutyPct: row.importDutyPct,
        excisePct: row.excisePct,
        vatPct: row.vatPct,
        qty: row.qty,
        grossKg: row.grossKg,
        netKg: row.netKg,
        fobUsd: row.fobUsd,
        fobPerKgUsd: row.fobPerKgUsd,
        customsValueUsd: row.customsValueUsd,
        lineTaxesKes: row.lineTaxesKes,
        templatePayableKes: row.templatePayableKes,
        containers: row.containers,
        sourceLabel: row.sourceLabel,
        valuesFlag: row.valuesFlag,
        correctedHs: row.correctedHs,
        correctedDutyPct: row.correctedDutyPct,
        note: row.note,
        consignee: row.consignee,
        supplier: row.supplier,
        idfNo: row.idfNo,
      };
      const { rowId, ...rest } = record;
      return prisma.previousValue.upsert({ where: { rowId }, create: record, update: rest });
    }));
  }
  result.saved = write.length;
  return result;
}

export async function rememberPreviousRows(rows: PreviousRow[]): Promise<void> {
  if (!rows.length) return;
  try {
    await savePreviousRows(rows);
  } catch (error) {
    console.warn("Previous values auto-save failed.", error instanceof Error ? error.message : error);
  }
}

export function rowsFromCsv(text: string): PreviousRow[] {
  const records = parseCsv(text);
  if (!records.length) return [];
  const idf = "idf_row_id" in records[0];
  return records.map((record) => (idf ? idfRow(record) : acdRow(record))).filter((row): row is PreviousRow => Boolean(row));
}
