import ExcelJS from "exceljs";
import { workbookToBuffer } from "@/lib/exporters";
import { PROFIT_PRIVATE, type ProfitBill, type ProfitClientTotal } from "@/lib/profit";

export async function profitWorkbook(input: { client: string; period: string; rate: number; rows: ProfitBill[]; totals: ProfitClientTotal[]; grand: { costKsh: number; chargedKsh: number; profitKsh: number } }): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet("Summary");
  summary.addRow([PROFIT_PRIVATE]);
  summary.addRow(["CARGOKING EXPRESS LIMITED"]);
  summary.addRow(["Profit & Loss"]);
  summary.addRow([`Client: ${input.client}`]);
  summary.addRow([`Period: ${input.period}`]);
  summary.addRow([`USD rate: 1 USD = ${input.rate} KSh`]);
  summary.addRow([]);
  summary.addRow(["Client", "Files", "Total cost KSh", "Total charged KSh", "Net profit/loss KSh", "Not billed"]);
  for (const total of input.totals) summary.addRow([total.client, total.files, total.costKsh, total.chargedKsh, total.profitKsh, total.unbilled]);
  summary.addRow(["Grand total", input.rows.length, input.grand.costKsh, input.grand.chargedKsh, input.grand.profitKsh, input.totals.reduce((sum, row) => sum + row.unbilled, 0)]);
  const lines = book.addWorksheet("Charges");
  lines.addRow([PROFIT_PRIVATE]);
  lines.addRow(["BL", "Client", "Consignee", "Containers", "Date", "Charge", "Currency", "Amount", "Rate", "KSh", "Cost KSh", "Charged KSh", "Profit/Loss KSh", "Margin %", "Invoice ref"]);
  for (const row of input.rows) {
    const shared = [row.blNumber, row.client, row.consignee, row.containers, row.date || "", "", "", "", "", "", row.costKsh, row.chargedKsh ?? "Not billed", row.profitKsh ?? "", row.margin ?? "", row.invoiceRef];
    if (!row.lines.length) lines.addRow(shared);
    for (const line of row.lines) {
      lines.addRow([row.blNumber, row.client, row.consignee, row.containers, row.date || "", line.label, line.currency, line.original, line.rate, line.ksh, row.costKsh, row.chargedKsh ?? "Not billed", row.profitKsh ?? "", row.margin ?? "", row.invoiceRef]);
    }
  }
  return workbookToBuffer(book);
}
