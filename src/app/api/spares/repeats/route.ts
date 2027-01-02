import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { canSeeSparesSummary } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { SPARES_STORE_NAME } from "@/lib/spares";
import { spareFrequentRepeatsPdf } from "@/lib/spares-pdf";
import { spareFrequentRepeatsWorkbook } from "@/lib/spares-repeats-xlsx";
import { spareFrequentRepeats } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSparesSummary(user)) return NextResponse.json({ error: "Frequent repeats is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  try {
    const report = await spareFrequentRepeats(user, { from: url.searchParams.get("from") || "", to: url.searchParams.get("to") || "" });
    const format = url.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
    const fileName = `${SPARES_STORE_NAME} Frequent repeats ${report.from} to ${report.to}.${format}`;
    if (format === "xlsx") {
      const bytes = await spareFrequentRepeatsWorkbook(report);
      return new NextResponse(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": contentDisposition("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName, true),
        },
      });
    }
    const pdf = await spareFrequentRepeatsPdf(report);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the repeats report";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
