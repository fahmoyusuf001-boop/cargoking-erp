import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { workbookToBuffer } from "@/lib/exporters";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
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
  });
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Trips");
  sheet.addRow([`Monthly trips ${report.from} to ${report.to}`]);
  sheet.addRow(["Transporter", "Loaded", "Container", "BL", "Client", "Destination", "Base rate", "Extra", "Fuel", "Net owed", "Payment due"]);
  for (const row of report.rows) sheet.addRow([row.owner, row.date, row.container, row.blNumber, row.client, row.destination, row.base, row.extra, row.fuel, row.net, row.due]);
  const buffer = await workbookToBuffer(book);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="trips-${report.month}.xlsx"`,
    },
  });
}
