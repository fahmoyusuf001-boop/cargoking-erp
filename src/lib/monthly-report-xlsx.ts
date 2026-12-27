import ExcelJS from "exceljs";
import { workbookToBuffer } from "@/lib/exporters";
import { monthLabel } from "@/lib/monthly-reports";
import type { ReportSheet } from "@/server/monthly-report-data";

export async function monthlyReportWorkbook(monthKey: string, sheets: ReportSheet[], summary: { name: string; rows: number; total: string; notes: string }[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const cover = book.addWorksheet("Summary");
  cover.addRow([`Cargoking ERP monthly reports - ${monthLabel(monthKey)}`]);
  cover.addRow(["Report", "Rows", "Total", "Notes"]);
  for (const row of summary) cover.addRow([row.name, row.rows, row.total, row.notes]);
  for (const sheet of sheets) {
    const page = book.addWorksheet(sheet.name.slice(0, 31));
    page.addRow([sheet.title]);
    page.addRow(sheet.headers);
    for (const row of sheet.rows) page.addRow(row);
    if ((sheet.total != null || sheet.totalLabel) && !sheet.failed) {
      const total = sheet.headers.map(() => "");
      total[0] = "Total";
      if (sheet.totalLabel) total[1] = sheet.totalLabel;
      else {
        const amountAt = sheet.headers.findIndex((header) => /net owed|amount paid|total spend|balance|detention usd/i.test(header));
        if (amountAt >= 0) total[amountAt] = String(sheet.total);
      }
      page.addRow(total);
    }
  }
  return workbookToBuffer(book);
}
