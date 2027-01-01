import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { canSeeSparesSummary } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareSummaryFileName } from "@/lib/spares-summary";
import { spareSummaryPdf } from "@/lib/spares-pdf";
import { spareSummaryWorkbook } from "@/lib/spares-summary-xlsx";
import { sparesSummary } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSparesSummary(user)) return NextResponse.json({ error: "The Summary dashboard is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  try {
    const summary = await sparesSummary(user, {
      period: url.searchParams.get("period") || "month",
      from: url.searchParams.get("from") || "",
      to: url.searchParams.get("to") || "",
    });
    const format = url.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
    const fileName = spareSummaryFileName(summary.period, format);
    if (format === "xlsx") {
      const bytes = await spareSummaryWorkbook(summary);
      return new NextResponse(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": contentDisposition("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName, true),
        },
      });
    }
    const pdf = await spareSummaryPdf({
      periodLabel: summary.period.label,
      seeCost: summary.seeCost,
      seeProfit: summary.seeProfit,
      seeStockValue: summary.seeStockValue,
      salesKes: summary.salesKes,
      costKes: summary.costKes,
      profitKes: summary.profitKes,
      marginPct: summary.marginPct,
      purchasesKes: summary.purchasesKes,
      stockValueKes: summary.stockValueKes,
      payments: summary.payments,
      months: summary.months,
      aging: summary.aging,
      slowMoving: summary.slowMoving,
      topBySales: summary.topBySales,
      topByQty: summary.topByQty,
      topByProfit: summary.topByProfit,
    });
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the summary";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
