import ExcelJS from "exceljs";
import { workbookToBuffer } from "@/lib/exporters";
import { SPARES_PDF_HEADER, SPARES_STORE_NAME } from "@/lib/spares";
import type { SparesSummary } from "@/server/spares";

export async function spareSummaryWorkbook(summary: SparesSummary): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = SPARES_STORE_NAME;
  const cover = book.addWorksheet("Summary");
  for (const line of SPARES_PDF_HEADER.split("\n")) cover.addRow([line]);
  cover.addRow([]);
  cover.addRow(["Period", summary.period.label]);
  cover.addRow(["Total sales", summary.salesKes]);
  if (summary.seeCost) cover.addRow(["Total cost (COGS)", summary.costKes ?? 0]);
  if (summary.seeProfit) cover.addRow(["Total profit", summary.profitKes ?? 0]);
  if (summary.seeProfit) cover.addRow(["Margin %", summary.marginPct ?? 0]);
  if (summary.seeCost) cover.addRow(["Purchases / supplier spend", summary.purchasesKes ?? 0]);
  if (summary.seeStockValue) cover.addRow(["Stock value at period end", summary.stockValueKes ?? 0]);
  cover.addRow(["Cash", summary.payments.cashKes]);
  cover.addRow(["M-PESA", summary.payments.mpesaKes]);
  cover.addRow(["Credit", summary.payments.creditKes]);

  const months = book.addWorksheet("Months");
  const monthHeaders = ["Month", "Sales", "Cash", "M-PESA", "Credit"];
  if (summary.seeCost) monthHeaders.push("Cost", "Purchases");
  if (summary.seeProfit) monthHeaders.push("Profit", "Margin %");
  months.addRow(monthHeaders);
  for (const row of summary.months) {
    const values: (string | number)[] = [row.month, row.salesKes, row.cashKes, row.mpesaKes, row.creditKes];
    if (summary.seeCost) values.push(row.costKes ?? 0, row.purchasesKes ?? 0);
    if (summary.seeProfit) values.push(row.profitKes ?? 0, row.marginPct ?? 0);
    months.addRow(values);
  }

  const aging = book.addWorksheet("Credit aging");
  aging.addRow(["Bucket", "Balance"]);
  aging.addRow(["Not due", summary.aging.notDue]);
  aging.addRow(["1-7 days overdue", summary.aging.d1to7]);
  aging.addRow(["8-30 days overdue", summary.aging.d8to30]);
  aging.addRow(["30+ days overdue", summary.aging.d30plus]);
  aging.addRow([]);
  aging.addRow(["Invoice", "Customer", "Due", "Balance", "Bucket"]);
  for (const row of summary.agingRows) aging.addRow([row.invoiceNo, row.customer, row.dueDate, row.balanceKes, row.bucket]);

  const slow = book.addWorksheet("Slow moving");
  slow.addRow(["Code", "Name", "Qty", "Last sale"]);
  for (const row of summary.slowMoving) slow.addRow([row.code, row.name, row.qty, row.lastSold || "never"]);

  const qty = book.addWorksheet("Top by quantity");
  qty.addRow(["Code", "Name", "Qty", "Sales"]);
  for (const row of summary.topByQty) qty.addRow([row.code, row.name, row.qty, row.salesKes]);
  const sales = book.addWorksheet("Top by sales value");
  sales.addRow(summary.seeProfit ? ["Code", "Name", "Sales", "Qty", "Profit"] : ["Code", "Name", "Sales", "Qty"]);
  for (const row of summary.topBySales) {
    sales.addRow(summary.seeProfit ? [row.code, row.name, row.salesKes, row.qty, row.profitKes ?? 0] : [row.code, row.name, row.salesKes, row.qty]);
  }
  if (summary.seeProfit) {
    const profit = book.addWorksheet("Top profit");
    profit.addRow(["Code", "Name", "Profit"]);
    for (const row of summary.topByProfit) profit.addRow([row.code, row.name, row.profitKes]);
  }
  if (summary.seeCost) {
    const purchases = book.addWorksheet("Purchases");
    purchases.addRow(["Received", "Supplier", "Invoice", "Amount"]);
    for (const row of summary.purchases) purchases.addRow([row.receivedAt.toISOString().slice(0, 10), row.supplier, row.invoiceNumber, row.amountKes]);
  }
  return workbookToBuffer(book);
}
