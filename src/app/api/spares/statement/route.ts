import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { spareStatementFileName } from "@/lib/spares";
import { spareStatementPdf } from "@/lib/spares-pdf";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareStatement } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSpares(user)) return NextResponse.json({ error: "AYG AUTO SPARES is not on your account" }, { status: 403 });
  const customerId = new URL(req.url).searchParams.get("customerId") || "";
  try {
    const statement = await spareStatement(user, customerId);
    const pdf = await spareStatementPdf({ customer: statement.customer.name, balanceKes: statement.balanceKes, rows: statement.rows });
    const fileName = spareStatementFileName(statement.customer.name, nairobiToday());
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the statement";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
