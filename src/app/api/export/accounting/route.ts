import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested, statementPdfName } from "@/lib/file-download";
import { denyUnless } from "@/lib/permissions";
import { chargeLinesForStatement, statementFileName, statementPeriod } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { letterheadStatementPdf, plainStatementXlsx, statementTitle } from "@/lib/office-export";
import { creditsForBls, listStatements } from "@/server/flow-store";

function download(buffer: Buffer, contentType: string, filename: string, downloadFile: boolean) {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": contentDisposition(contentType, filename, downloadFile),
    },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const month = url.searchParams.get("month") || "";
  const client = url.searchParams.get("client") || "";
  const consignee = url.searchParams.get("consignee") || "";
  const loaded = await listStatements(user!);
  const rows = loaded.rows.filter((row) => {
    if (month && row.monthKey !== month) return false;
    if (client && row.clientLabel !== client && row.clientKey !== client) return false;
    if (consignee && row.consigneeName.toLowerCase() !== consignee.toLowerCase()) return false;
    return true;
  });
  const fromQuery = url.searchParams.get("from");
  const toQuery = url.searchParams.get("to");
  const title = client ? `Statement — ${client} — ${month || "all months"}` : consignee ? statementTitle(consignee, fromQuery, toQuery) : `Statements ${month || ""}`.trim();
  const period = statementPeriod(month, fromQuery, toQuery, rows.map((row) => row.gateInDate));
  const clientName = client || (consignee ? consignee : rows.length === 1 ? rows[0].clientLabel : "All clients");
  const periodLabel = period.from && period.to ? `${period.from} to ${period.to}` : month || "All dates";
  if (format === "pdf") {
    const buffer = await letterheadStatementPdf(title, rows, { client: clientName, period: periodLabel });
    const pdfName = statementPdfName(clientName, period.to || nairobiToday());
    return download(buffer, "application/pdf", pdfName, downloadRequested(req.url));
  }
  const credits = await creditsForBls(rows.map((row) => row.id));
  const lines = rows.flatMap((row) => chargeLinesForStatement({ ...row, goodsDescription: row.goodsDescription }, credits.filter((credit) => credit.blId === row.id)));
  const buffer = await plainStatementXlsx({ client: clientName, from: period.from, to: period.to, generated: nairobiToday(), lines });
  return download(buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", statementFileName(clientName, period.from, period.to), true);
}
