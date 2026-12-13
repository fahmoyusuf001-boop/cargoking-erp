import { NextResponse } from "next/server";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { DEFAULT_DUTY_PARAMS, type DutyInputLine, type DutyParams } from "@/lib/duty/engine";
import { dutyEstimatePdf, dutyWorkbook } from "@/lib/duty/export";
import { normalizeClientKey } from "@/lib/client-access";
import { nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const format = new URL(req.url).searchParams.get("format");
  const job = await prisma.customsCalculation.findUnique({ where: { id } });
  if (!job) return NextResponse.json({ error: "Calculation not found" }, { status: 404 });
  if (!(isAdmin(user) || isSuperAdmin(user))) {
    const rows = await prisma.clientAssignment.findMany({ where: { module: "CUSTOMS" }, select: { userId: true, clientKey: true } });
    const key = normalizeClientKey(job.clientKey);
    const allowed = rows.some((row) => row.userId === user.id && row.clientKey === "ALL") || !rows.some((row) => row.clientKey === key) || rows.some((row) => row.userId === user.id && row.clientKey === key);
    if (!allowed) return NextResponse.json({ error: "Calculation not found" }, { status: 404 });
  }
  const payload = job.payload as { fx?: number; freight?: number; lines?: DutyInputLine[] };
  const params: DutyParams = { ...DEFAULT_DUTY_PARAMS, fx: Number(payload.fx) || 130, freight: Number(payload.freight) || 0 };
  const lines = payload.lines || [];
  if (format === "xlsx") {
    const body = await dutyWorkbook(params, lines);
    return new NextResponse(new Uint8Array(body), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="duty-${job.blNumber || job.id}.xlsx"` } });
  }
  const body = await dutyEstimatePdf(`${job.consignee || "Duty estimate"} ${job.blNumber}`.trim(), params, lines);
  const filename = pdfFileName(["Duty_estimate", job.blNumber || job.id, nairobiToday()]);
  return new NextResponse(new Uint8Array(body), { headers: { "content-type": "application/pdf", "content-disposition": contentDisposition("application/pdf", filename, downloadRequested(req.url)) } });
}
