import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { spareJobCardPdfFileName } from "@/lib/spares-jobs";
import { spareJobCardPdf } from "@/lib/spares-pdf";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareJobCardPdfData } from "@/server/spares-jobs";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSpares(user)) return NextResponse.json({ error: "AYG AUTO SPARES is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const blank = url.searchParams.get("blank") === "1";
  try {
    const data = await spareJobCardPdfData(user, id);
    const pdf = await spareJobCardPdf({ ...data, blank });
    const fileName = spareJobCardPdfFileName({ plate: data.detail.plate, openedAt: data.detail.openedAt, number: data.detail.number, blank });
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the job card";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
