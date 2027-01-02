import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { spareReceiptPhoto } from "@/server/spares";
import { confirmSpareInvoice, previewSpareInvoice } from "@/server/spare-invoice";
import type { SpareInvoiceMatch } from "@/lib/spare-invoice";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  try {
    const receipt = await spareReceiptPhoto(user, id);
    return new NextResponse(new Uint8Array(receipt.invoiceBytes || []), {
      headers: {
        "Content-Type": receipt.invoiceMime || "image/jpeg",
        "Content-Disposition": `inline; filename="${(receipt.invoiceName || "invoice").replace(/"/g, "")}"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invoice photo not found";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    const type = req.headers.get("content-type") || "";
    if (type.includes("application/json")) {
      const body = await req.json() as { supplier?: string; lines?: SpareInvoiceMatch[] };
      const order = await confirmSpareInvoice(user, { supplier: body.supplier || "", lines: body.lines || [] });
      return NextResponse.json({ id: order.id, status: order.status });
    }
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new OfficeError("Choose a supplier invoice");
    if (file.size > 4_000_000) throw new OfficeError("Invoice file must be under 4 MB");
    return NextResponse.json(await previewSpareInvoice(user, file));
  } catch (error) {
    const message = error instanceof OfficeError ? error.message : "Could not read that supplier invoice";
    const status = error instanceof OfficeError ? error.status : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
