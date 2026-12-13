import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { tripStatementPdf } from "@/lib/transport-pdf";
import { monthlyTrips } from "@/server/transport-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "TRANSPORT", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const url = new URL(req.url);
  const month = url.searchParams.get("month") || "";
  const owner = url.searchParams.get("owner") || "";
  if (!owner) return NextResponse.json({ error: "Choose a transporter" }, { status: 400 });
  const report = await monthlyTrips(month, { owner });
  const pdf = await tripStatementPdf({ owner, from: report.from, to: report.to, rows: report.rows });
  const safe = owner.replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "owner";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Trip_statement", safe, report.month]), downloadRequested(req.url)),
    },
  });
}
