import { NextResponse } from "next/server";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { matrixPdf, matrixXlsx, statementMatrix, statementTitle } from "@/lib/office-export";
import { listStatements } from "@/server/flow-store";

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
  const month = url.searchParams.get("month") || "";
  const client = url.searchParams.get("client") || "";
  const consignee = url.searchParams.get("consignee") || "";
  const loaded = await listStatements();
  const rows = loaded.rows.filter((row) => {
    if (month && row.monthKey !== month) return false;
    if (client && row.clientLabel !== client && row.clientKey !== client) return false;
    if (consignee && row.consigneeName.toLowerCase() !== consignee.toLowerCase()) return false;
    return true;
  });
  const title = client ? `Statement — ${client} — ${month || "all months"}` : consignee ? statementTitle(consignee, url.searchParams.get("from"), url.searchParams.get("to")) : `Statements ${month || ""}`.trim();
  const matrix = statementMatrix(rows);
  const buffer = format === "pdf"
    ? await matrixPdf(title, matrix, "CARGOKING EXPRESS LIMITED. Amounts in KSH.")
    : await matrixXlsx(title, matrix);
  return file(buffer, format, client || month ? "cargoking-statement" : "cargoking-accounting");
}
