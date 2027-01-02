import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { workbookToBuffer } from "@/lib/exporters";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { paymentModeLabel } from "@/lib/transport";
import { monthlyTrips } from "@/server/transport-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "TRANSPORT", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const url = new URL(req.url);
  const report = await monthlyTrips(url.searchParams.get("month") || "", {
    client: url.searchParams.get("client") || "",
    truck: url.searchParams.get("truck") || "",
    owner: url.searchParams.get("owner") || "",
    destination: url.searchParams.get("destination") || "",
    bl: url.searchParams.get("bl") || "",
    status: url.searchParams.get("status") || "",
  });
  const paid = url.searchParams.get("status") === "paid";
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(paid ? "Paid trips" : "Trips");
  if (paid) {
    sheet.addRow([`Paid trips ${report.from} to ${report.to}`]);
    sheet.addRow(["Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Owner", "Destination", "Driver Mileage", "Amount paid", "Paid date", "Mode", "Reference", "Paid by"]);
    for (const row of report.rows) sheet.addRow([row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.owner, row.destination, row.driverMileageAmount, row.paidAmount, row.paidOn, row.mode ? paymentModeLabel(row.mode) : "", row.reference, row.paidBy]);
    sheet.addRow(["Total", "", "", "", "", "", "", "", "", report.rows.reduce((sum, row) => sum + row.paidAmount, 0)]);
  } else {
    sheet.addRow([`Monthly trips ${report.from} to ${report.to}`]);
    sheet.addRow(["Transporter", "Loaded", "Truck", "Container", "Empty return", "BL", "Client", "Destination", "Base rate", "Extra", "Fuel", "Driver Mileage", "Net owed", "Payment due"]);
    for (const row of report.rows) sheet.addRow([row.owner, row.date, row.truckLabel, row.container, row.emptyReturn, row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, row.client, row.destination, row.base, row.extra, row.fuel, row.driverMileageAmount, row.net, row.due]);
    sheet.addRow(["Total", "", "", "", "", "", "", "", "", "", "", "", report.rows.reduce((sum, row) => sum + row.net, 0)]);
  }
  const buffer = await workbookToBuffer(book);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="trips-${report.month}.xlsx"`,
    },
  });
}
