import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { printShippingDue } from "@/server/shipping-due";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL(req.url);
  const on = url.searchParams.get("on");
  const day = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : null;
  const rawIds = url.searchParams.get("ids");
  const selectedIds = rawIds == null ? null : [...new Set(rawIds.split(",").map((id) => id.trim()).filter(Boolean))];
  try {
    const { pdf, number } = await printShippingDue(user, day, selectedIds);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Shipping_due", number]), downloadRequested(req.url)),
      },
    });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
