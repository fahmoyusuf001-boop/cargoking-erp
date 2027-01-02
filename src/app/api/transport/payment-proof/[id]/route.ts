import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { contentDisposition, downloadRequested } from "@/lib/file-download";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "TRANSPORT", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const { id } = await ctx.params;
  const batch = await prisma.tripPaymentBatch.findUnique({ where: { id }, include: { proofFile: true } });
  if (!batch?.proofFile) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const bytes = new Uint8Array(batch.proofFile.bytes);
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": batch.proofFile.mimeType || "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDisposition(batch.proofFile.mimeType || "application/octet-stream", batch.proofFile.fileName, downloadRequested(req.url)),
    },
  });
}
