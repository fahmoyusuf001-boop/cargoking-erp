import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { canSeePreviousValues } from "@/lib/permissions";
import { searchPreviousRows } from "@/lib/acd-search";
import { displayConsignee, parsePreviousSort, sortPrevious, type PreviousRow } from "@/lib/previous-values";
import { loadPrevious } from "@/server/previous-values";

const columns: { header: string; value: (row: PreviousRow) => string | number }[] = [
  { header: "Date", value: (row) => row.recordDate || "" },
  { header: "Client", value: (row) => row.clientGroup },
  { header: "Consignee", value: (row) => displayConsignee(row) },
  { header: "Supplier", value: (row) => row.supplier },
  { header: "Description", value: (row) => row.description },
  { header: "HS code", value: (row) => row.hsCode },
  { header: "Import duty %", value: (row) => row.importDutyPct ?? "" },
  { header: "Excise %", value: (row) => row.excisePct ?? "" },
  { header: "VAT %", value: (row) => row.vatPct ?? "" },
  { header: "Qty", value: (row) => row.qty ?? "" },
  { header: "Gross kg", value: (row) => row.grossKg ?? "" },
  { header: "Net kg", value: (row) => row.netKg ?? "" },
  { header: "FOB USD", value: (row) => row.fobUsd ?? "" },
  { header: "FOB/kg USD", value: (row) => row.fobPerKgUsd ?? "" },
  { header: "Customs value USD", value: (row) => row.customsValueUsd ?? "" },
  { header: "Line taxes KES", value: (row) => row.lineTaxesKes ?? "" },
  { header: "Template total KES", value: (row) => row.templatePayableKes ?? "" },
  { header: "Containers", value: (row) => row.containers },
  { header: "Source", value: (row) => row.sourceLabel },
  { header: "IDF no", value: (row) => row.idfNo },
  { header: "Corrected HS", value: (row) => row.correctedHs },
  { header: "Corrected duty %", value: (row) => row.correctedDutyPct ?? "" },
  { header: "Note", value: (row) => row.note },
  { header: "Values flag", value: (row) => row.valuesFlag },
];

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canSeePreviousValues(user)) return NextResponse.json({ error: "Previous Values is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const q = url.searchParams.get("q") || "";
  const kind = url.searchParams.get("tab") === "idf" ? "IDF" : "ACD";
  const sort = parsePreviousSort(url.searchParams.get("sort") || undefined);
  const dir = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
  const rows = sortPrevious(searchPreviousRows(await loadPrevious(kind), q).rows, sort, dir);
  const name = kind === "IDF" ? "Previous_values_IDF" : "Previous_values";
  if (url.searchParams.get("format") === "csv") {
    const lines = [columns.map((column) => column.header).join(",")];
    for (const row of rows) {
      lines.push(columns.map((column) => {
        const value = String(column.value(row));
        return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
      }).join(","));
    }
    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}.csv"`,
      },
    });
  }
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(kind === "IDF" ? "IDF" : "Duty templates");
  sheet.addRow(columns.map((column) => column.header));
  for (const row of rows) sheet.addRow(columns.map((column) => column.value(row)));
  const buffer = await book.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });
}
