import { NextResponse } from "next/server";
import { nairobiToday } from "@/lib/dates";
import { denyUnless } from "@/lib/permissions";
import { chargeLinesForStatement, statementFileName } from "@/lib/office";
import { letterheadChargesPdf, plainStatementXlsx } from "@/lib/office-export";
import { getCurrentUser } from "@/lib/session";
import { creditsForBls, getStatement } from "@/server/flow-store";

function download(buffer: Buffer, contentType: string, filename: string) {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${contentType === "application/pdf" ? "inline" : "attachment"}; filename="${filename.replace(/"/g, "")}"`,
    },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const url = new URL(req.url);
  const bl = url.searchParams.get("bl") || "";
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "xlsx";
  const row = await getStatement(bl, user!);
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const credits = (await creditsForBls([row.id])).filter((credit) => credit.blId === row.id);
  const lines = chargeLinesForStatement({ ...row, goodsDescription: row.goodsDescription }, credits);
  const day = row.gateInDate || nairobiToday();
  if (format === "pdf") {
    const containers = row.containers.map((container) => `${container.size} ${container.number}`).join(", ");
    const buffer = await letterheadChargesPdf({
      blNumber: row.blNumber,
      client: row.clientLabel,
      containers,
      goodsDescription: row.goodsDescription,
      date: day,
      lines,
    });
    return download(buffer, "application/pdf", `Charges for BL ${row.blNumber}.pdf`);
  }
  const buffer = await plainStatementXlsx({
    client: row.clientLabel,
    from: day,
    to: day,
    generated: nairobiToday(),
    lines,
  });
  return download(buffer, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", statementFileName(row.clientLabel, day, day));
}
