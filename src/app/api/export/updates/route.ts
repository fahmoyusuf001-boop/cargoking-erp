import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { matrixPdf, matrixXlsx, updatesMatrix } from "@/lib/office-export";
import { listUpdates } from "@/server/office-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "CLEARING", "edit")) {
    return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  }
  const url = new URL(req.url);
  const raw = url.searchParams.get("tab") || "all";
  const tab = raw === "vessel" ? "vessel" : raw === "discharge" || raw === "awaiting" ? "discharge" : raw === "gate" || raw === "discharged" || raw === "gated" ? "gate" : raw === "registered" ? "registered" : "all";
  const { rows } = await listUpdates(user, tab);
  const matrix = updatesMatrix(rows);
  const title = tab === "vessel" ? "Awaiting Vessel" : tab === "discharge" ? "Awaiting Discharge" : tab === "gate" ? "Discharged/Gate In" : tab === "registered" ? "Entry Registered" : "All files";
  if (url.searchParams.get("format") === "pdf") {
    const buffer = await matrixPdf(title, matrix);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Updates", title, nairobiToday()]), downloadRequested(req.url)) },
    });
  }
  const buffer = await matrixXlsx(title, matrix);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cargoking-${tab}.xlsx"`,
    },
  });
}
