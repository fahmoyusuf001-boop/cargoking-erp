import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { SPARES_STORE_NAME } from "@/lib/spares";
import { sparePendingInvoicePdf } from "@/lib/spares-pdf";
import { canShareSparePendingInvoice } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { sparePendingInvoice } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canShareSparePendingInvoice(user)) return NextResponse.json({ error: "Only a Spares manager or admin can open a pending invoice" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  try {
    const issue = await sparePendingInvoice(user, id);
    const pdf = await sparePendingInvoicePdf({
      kind: issue.kind,
      plate: issue.plate,
      ownerName: issue.ownerName,
      customer: issue.customer.name,
      jobCardNo: issue.jobCardNo,
      invoiceNo: issue.invoiceNo,
      dueDate: issue.dueDate ? issue.dueDate.toISOString().slice(0, 10) : null,
      totalKes: issue.totalKes,
      paidKes: issue.paidKes,
      lines: issue.lines.map((line) => ({ code: line.part.code, name: line.part.name, qty: line.qty, unitPriceKes: line.unitPriceKes })),
    });
    const fileName = `${SPARES_STORE_NAME} PENDING UNPAID ${issue.plate}.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the pending invoice";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
