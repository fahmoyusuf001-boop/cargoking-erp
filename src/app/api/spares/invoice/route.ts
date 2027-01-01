import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { spareReceiptPhoto } from "@/server/spares";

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
