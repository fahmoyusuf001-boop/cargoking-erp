import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { assertProfitAccess } from "@/server/profit-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    assertProfitAccess(user);
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
  const blId = new URL(req.url).searchParams.get("bl") || "";
  const charge = await prisma.profitCharge.findUnique({ where: { blId }, include: { storedFile: true } });
  if (!charge?.storedFile) return NextResponse.json({ error: "No invoice file" }, { status: 404 });
  return new NextResponse(new Uint8Array(charge.storedFile.bytes), {
    headers: {
      "Content-Type": charge.storedFile.mimeType || "application/octet-stream",
      "Content-Disposition": contentDisposition(charge.storedFile.mimeType || "application/octet-stream", charge.storedFile.fileName, downloadRequested(req.url)),
    },
  });
}
