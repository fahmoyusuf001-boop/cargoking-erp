import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { SPARES_STORE_NAME } from "@/lib/spares";
import { spareIssueReceiptPdf } from "@/lib/spares-pdf";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareIssueReceipt } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSpares(user)) return NextResponse.json({ error: "AYG AUTO SPARES is not on your account" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  try {
    const issue = await spareIssueReceipt(user, id);
    const approver = issue.creditApprovedById
      ? (await (await import("@/lib/prisma")).prisma.user.findUnique({ where: { id: issue.creditApprovedById }, select: { name: true } }))?.name || null
      : null;
    const pdf = await spareIssueReceiptPdf({
      kind: issue.kind,
      plate: issue.plate,
      ownerName: issue.ownerName,
      outsideTruck: issue.outsideTruck,
      customer: issue.customer.name,
      jobCardNo: issue.jobCardNo,
      payMode: issue.payMode,
      decidedAt: issue.invoicedAt || issue.decidedAt || issue.createdAt,
      invoiceNo: issue.invoiceNo,
      mpesaCode: issue.mpesaCode,
      dueDate: issue.dueDate ? issue.dueDate.toISOString().slice(0, 10) : null,
      creditApprovedBy: approver,
      lines: issue.lines.map((line) => ({ code: line.part.code, name: line.part.name, qty: line.qty, unitPriceKes: line.unitPriceKes })),
    });
    const fileName = `${SPARES_STORE_NAME} ${issue.invoiceNo || issue.plate} invoice.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the receipt";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
