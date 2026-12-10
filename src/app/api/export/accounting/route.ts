import { NextResponse } from "next/server";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { accountingMatrix, cleanStatementPdf, matrixPdf, matrixXlsx, statementTitle } from "@/lib/office-export";
import { listAccounting, statementRows } from "@/server/office-store";

async function file(buffer: Buffer, format: string, name: string) {
  if (format === "pdf") {
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"` },
    });
  }
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
    },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const consignee = url.searchParams.get("consignee") || "";
  const rows = consignee
    ? await statementRows(consignee, url.searchParams.get("from"), url.searchParams.get("to"))
    : await listAccounting();
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const title = consignee ? statementTitle(consignee, from, to) : "Accounting — discharged files";
  const buffer = format === "pdf"
    ? consignee
      ? await cleanStatementPdf(consignee, from, to, rows)
      : await matrixPdf(title, accountingMatrix(rows), "Amounts in KSH. USD shipping is converted at the office rate.")
    : await matrixXlsx(title, accountingMatrix(rows));
  return file(buffer, format, consignee ? "cargoking-statement" : "cargoking-accounting");
}
