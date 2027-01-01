import { NextResponse } from "next/server";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { gatePassFileName } from "@/lib/field-loading";
import { gatePassPdf } from "@/lib/gate-pass-pdf";
import { canSeeFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { gatePassDocument } from "@/server/field-loading";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeFieldLoading(user)) return NextResponse.json({ error: "Field Loading is not on your account" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const pass = await gatePassDocument(id);
  if (!pass) return NextResponse.json({ error: "That gate pass was not found" }, { status: 404 });
  const pdf = await gatePassPdf(pass);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", gatePassFileName(pass.reference, pass.lines), downloadRequested(req.url)),
    },
  });
}
