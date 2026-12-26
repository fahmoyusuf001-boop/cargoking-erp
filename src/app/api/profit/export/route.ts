import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { profitPdf } from "@/lib/profit-pdf";
import { profitWorkbook } from "@/lib/profit-xlsx";
import { OfficeError } from "@/server/office-store";
import { loadProfit } from "@/server/profit-store";

function download(buffer: Buffer, contentType: string, filename: string, asDownload: boolean) {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": contentDisposition(contentType, filename, asDownload),
    },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL(req.url);
  try {
    const report = await loadProfit(user, {
      client: url.searchParams.get("client") || "ALL",
      month: url.searchParams.get("month") || "",
      from: url.searchParams.get("from") || "",
      to: url.searchParams.get("to") || "",
    }, "EXPORT");
    const payload = { client: report.client, period: report.period.label, rate: report.rate, rows: report.rows, totals: report.totals, grand: report.grand };
    const stamp = report.period.label.replace(/\s+/g, "-");
    if (url.searchParams.get("format") === "pdf") {
      return download(await profitPdf(payload), "application/pdf", `profit-${stamp}.pdf`, downloadRequested(req.url));
    }
    return download(await profitWorkbook(payload), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `profit-${stamp}.xlsx`, true);
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
