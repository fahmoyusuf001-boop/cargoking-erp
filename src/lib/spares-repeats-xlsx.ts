import ExcelJS from "exceljs";
import { workbookToBuffer } from "@/lib/exporters";
import { SPARES_PDF_HEADER, SPARES_STORE_NAME } from "@/lib/spares";
import type { SpareFrequentRepeats } from "@/server/spares";

export async function spareFrequentRepeatsWorkbook(report: SpareFrequentRepeats): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = SPARES_STORE_NAME;
  const sheet = book.addWorksheet("Frequent repeats");
  for (const line of SPARES_PDF_HEADER.split("\n")) sheet.addRow([line]);
  sheet.addRow([]);
  sheet.addRow(["From", report.from, "To", report.to]);
  sheet.addRow(["Truck", "Part", "Name", "Count", "Shortest interval (days)", "Last date", "Invoice", "Job card"]);
  for (const row of report.rows) {
    sheet.addRow([row.plate, row.code, row.name, row.count, row.shortestDays, row.lastDate, row.invoiceNo, row.jobCardNo]);
  }
  return workbookToBuffer(book);
}
