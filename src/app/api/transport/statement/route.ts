import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { paymentModeLabel } from "@/lib/transport";
import { paidTripsPdf, tripStatementPdf } from "@/lib/transport-pdf";
import { monthlyTrips } from "@/server/transport-store";
import { rowsForTripPrint, tripIdsFromQuery } from "@/lib/transport-print";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "TRANSPORT", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const url = new URL(req.url);
  const month = url.searchParams.get("month") || "";
  const owner = url.searchParams.get("owner") || "";
  const status = url.searchParams.get("status") || "";
  if (status !== "paid" && !owner) return NextResponse.json({ error: "Choose a transporter" }, { status: 400 });
  const report = await monthlyTrips(month, {
    owner,
    client: url.searchParams.get("client") || "",
    truck: url.searchParams.get("truck") || "",
    destination: url.searchParams.get("destination") || "",
    bl: url.searchParams.get("bl") || "",
    status,
  });
  const printed = rowsForTripPrint(report.rows, tripIdsFromQuery(url.searchParams.get("ids")));
  const pdf = status === "paid"
    ? await paidTripsPdf({ from: report.from, to: report.to, rows: printed.map((row) => ({ date: row.date, truck: row.truckLabel, container: row.container, emptyReturn: row.emptyReturn, blNumber: row.blNumber, client: row.client, owner: row.owner, destination: row.destination, paidAmount: row.paidAmount, paidOn: row.paidOn, mode: paymentModeLabel(row.mode), reference: row.reference, paidBy: row.paidBy })) })
    : await tripStatementPdf({
      owner,
      from: report.from,
      to: report.to,
      rows: printed.map((row) => ({ ...row, truck: row.truckLabel, date: row.date, due: row.due, mileage: row.driverMileageAmount })),
    });
  const safe = (owner || "paid").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "trips";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Trip_statement", safe, report.month]), downloadRequested(req.url)),
    },
  });
}
