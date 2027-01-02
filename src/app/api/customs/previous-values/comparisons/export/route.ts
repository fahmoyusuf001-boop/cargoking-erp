import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { searchComparisons } from "@/lib/acd-search";
import { canSeePreviousValues } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { loadComparisons } from "@/server/acd-compare";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canSeePreviousValues(user)) return NextResponse.json({ error: "Previous Values is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const q = url.searchParams.get("q") || "";
  const flagged = url.searchParams.get("flag") === "1";
  const rows = searchComparisons(await loadComparisons(), q).rows.filter((row) => !flagged || row.steep);
  const header = ["Date", "Consignee", "Client", "Reference", "Description", "HS code", "Gross kg", "Original FOB USD", "Original FOB/kg", "Original duty KES", "ACD FOB USD", "ACD FOB/kg", "ACD duty KES", "Line reduction %", "Shipment FOB cut %", "Duty difference KES", "Flag", "Comment"];
  const body = rows.flatMap((row) => row.lines.map((line) => [
    row.recordDate || "",
    row.consignee,
    row.clientGroup,
    row.reference,
    line.description,
    line.hsCode,
    line.grossKg ?? "",
    line.originalFobUsd ?? "",
    line.originalFobPerKg ?? "",
    line.originalDutyKes ?? "",
    line.acdFobUsd ?? "",
    line.acdFobPerKg ?? "",
    line.acdDutyKes ?? "",
    line.reductionPct ?? "",
    row.fobCutPct ?? "",
    row.dutyDiffKes ?? "",
    row.steep ? row.flagReason || "Steep cut" : "",
    row.comment || "",
  ]));
  if (url.searchParams.get("format") === "csv") {
    const csv = [header, ...body].map((line) => line.map((cell) => {
      const value = String(cell);
      return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    }).join(",")).join("\n");
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="ACD_vs_Original.csv"' } });
  }
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("ACD vs Original");
  sheet.addRow(header);
  for (const line of body) sheet.addRow(line);
  const buffer = await book.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="ACD_vs_Original.xlsx"',
    },
  });
}
