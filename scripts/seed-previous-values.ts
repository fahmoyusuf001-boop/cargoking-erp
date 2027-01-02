import { readFileSync } from "fs";
import { join } from "path";
import { Prisma, PrismaClient } from "@prisma/client";
import { acdRow, idfRow, parseCsv, type PreviousRow } from "../src/lib/previous-values";

const prisma = new PrismaClient();

function data(row: PreviousRow): Prisma.PreviousValueUncheckedCreateInput {
  return {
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
}

export async function upsertPreviousRows(rows: PreviousRow[]) {
  const chunkSize = 40;
  for (let index = 0; index < rows.length; index += chunkSize) {
    const chunk = rows.slice(index, index + chunkSize);
    await prisma.$transaction(chunk.map((row) => {
      const record = data(row);
      const { rowId, ...rest } = record;
      return prisma.previousValue.upsert({ where: { rowId }, create: record, update: rest });
    }));
  }
}

async function main() {
  const dir = join(process.cwd(), "data/previous_values");
  const acd = parseCsv(readFileSync(join(dir, "previous_values.csv"), "utf8")).map(acdRow).filter((row): row is PreviousRow => Boolean(row));
  const idf = parseCsv(readFileSync(join(dir, "previous_values_idf.csv"), "utf8")).map(idfRow).filter((row): row is PreviousRow => Boolean(row));
  await upsertPreviousRows([...acd, ...idf]);
  const [acdCount, idfCount] = await Promise.all([
    prisma.previousValue.count({ where: { kind: "ACD" } }),
    prisma.previousValue.count({ where: { kind: "IDF" } }),
  ]);
  console.log(`previous values upserted acd=${acd.length} idf=${idf.length} stored acd=${acdCount} idf=${idfCount}`);
}

const entry = process.argv[1] || "";
if (entry.endsWith("seed-previous-values.ts") || entry.endsWith("seed-previous-values.js")) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : "previous values seed failed");
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
