import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { truckInspectionPdf } from "@/lib/inspection-pdf";
import { spareInspectionPdfFileName } from "@/lib/spares-jobs";
import { getCurrentUser } from "@/lib/session";
import { truckInspectionDetail } from "@/server/truck-inspection";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  try {
    const row = await truckInspectionDetail(user, id);
    const pdf = await truckInspectionPdf(row);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", spareInspectionPdfFileName({ plate: row.plate, inspectedAt: row.inspectedAt }), downloadRequested(req.url)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the inspection PDF";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
