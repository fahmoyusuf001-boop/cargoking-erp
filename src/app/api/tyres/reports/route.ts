import { NextResponse } from "next/server";
import { contentDisposition } from "@/lib/file-download";
import { canUseTyresTab } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { tyreReportsWorkbook } from "@/lib/tyre-reports-xlsx";
import { tyreReports } from "@/server/tyre-desk";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseTyresTab(user)) return NextResponse.json({ error: "Tyres is not on your account" }, { status: 403 });
  const report = await tyreReports(user);
  const bytes = await tyreReportsWorkbook(report);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Tyres report.xlsx", true),
    },
  });
}
