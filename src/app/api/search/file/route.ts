import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  const file = await prisma.attachment.findUnique({ where: { id }, include: { storedFile: true } });
  const slot = file?.slotKey || "";
  const allowed = slot.startsWith("returneir:") || slot === "doguarantee";
  if (!file?.storedFile || file.superseded || file.missingNote || !allowed) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (slot === "doguarantee") {
    await prisma.guaranteeDownload.create({ data: { blId: file.blId, userId: user.id, userName: user.name, truckPlate: "opened from search" } });
  }
  return new NextResponse(new Uint8Array(file.storedFile.bytes), {
    headers: {
      "Content-Type": file.storedFile.mimeType || "application/octet-stream",
      "Content-Disposition": contentDisposition(file.storedFile.mimeType || "application/octet-stream", file.fileName, downloadRequested(req.url)),
    },
  });
}
