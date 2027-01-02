import ExcelJS from "exceljs";
import { workbookToBuffer } from "@/lib/exporters";

export async function tyreReportsWorkbook(report: {
  perTyre: { serial: string; brand: string; kind: string; status: string; km: number; costKes: number; costPerKm: number | null }[];
  perTruck: { label: string; count: number }[];
  perDriver: { label: string; count: number }[];
  suspected: { label: string }[];
  retread: { serial: string; status: string; brand: string }[];
}): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const tyres = book.addWorksheet("Tyres");
  tyres.addRow(["Serial", "Brand", "Kind", "Status", "Km", "Cost KES", "Cost per km"]);
  for (const row of report.perTyre) tyres.addRow([row.serial, row.brand, row.kind, row.status, row.km, row.costKes, row.costPerKm ?? ""]);
  const trucks = book.addWorksheet("Per truck");
  trucks.addRow(["Month and truck", "Tyres fitted"]);
  for (const row of report.perTruck) trucks.addRow([row.label, row.count]);
  const drivers = book.addWorksheet("Per driver");
  drivers.addRow(["Month and driver", "Tyres fitted"]);
  for (const row of report.perDriver) drivers.addRow([row.label, row.count]);
  const suspected = book.addWorksheet("Suspected");
  suspected.addRow(["Suspected swap or missing"]);
  for (const row of report.suspected) suspected.addRow([row.label]);
  const retread = book.addWorksheet("Re-tread");
  retread.addRow(["Serial", "Brand", "Status"]);
  for (const row of report.retread) retread.addRow([row.serial, row.brand, row.status]);
  return workbookToBuffer(book);
}
