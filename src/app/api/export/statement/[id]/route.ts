import { NextResponse } from "next/server";
import { statementPdf, statementWorkbook } from "@/lib/exporters";
import { contentDisposition, downloadRequested, statementPdfName } from "@/lib/file-download";
import { nairobiToday } from "@/lib/dates";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import type { StatementModel } from "@/lib/statement";
import { writeAudit } from "@/lib/audit";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const { id } = await ctx.params;
  const statement = await prisma.statement.findUnique({ where: { id } });
  if (!statement) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const model = statement.snapshot as StatementModel;
  const format = new URL(req.url).searchParams.get("format");
  await writeAudit({
    userId: user!.id,
    action: "VIEW",
    entity: "Statement",
    entityId: id,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: `Exported statement ${statement.number}`,
  });
  if (format === "pdf") {
    const buffer = await statementPdf(model);
    const client = model.clientName || statement.number;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", statementPdfName(client, nairobiToday()), downloadRequested(req.url)),
      },
    });
  }
  const buffer = await statementWorkbook(model);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${statement.number}.xlsx"`,
    },
  });
}
