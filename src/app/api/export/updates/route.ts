import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { matrixPdf, matrixXlsx, updatesMatrix } from "@/lib/office-export";
import { listUpdates } from "@/server/office-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "CLEARING", "view") && !can(user, "ACCOUNTS", "view")) {
    return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  }
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab") === "discharged" ? "discharged" : url.searchParams.get("tab") === "awaiting" ? "awaiting" : "all";
  const { rows } = await listUpdates(tab);
  const matrix = updatesMatrix(rows);
  const title = tab === "awaiting" ? "Awaiting discharge" : tab === "discharged" ? "Discharged" : "All files";
  if (url.searchParams.get("format") === "pdf") {
    const buffer = await matrixPdf(title, matrix);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="cargoking-${tab}.pdf"` },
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
