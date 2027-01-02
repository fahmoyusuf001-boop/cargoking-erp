import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { spareAntiTheftPdfFileName } from "@/lib/spares-jobs";
import { spareAntiTheftPdf } from "@/lib/spares-pdf";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareJobAntiTheftReport } from "@/server/spares-jobs";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSpares(user)) return NextResponse.json({ error: "AYG AUTO SPARES is not on your account" }, { status: 403 });
  try {
    const report = await spareJobAntiTheftReport(user);
    const pdf = await spareAntiTheftPdf(report);
    const fileName = spareAntiTheftPdfFileName(new Date());
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the anti-theft report";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
