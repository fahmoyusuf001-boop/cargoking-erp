import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { slotMeta } from "@/lib/slots";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { visibleFileId } from "@/server/client-access";
import { LOST_UPLOAD_MESSAGE } from "@/server/stored-files";
import { contentDisposition, downloadRequested } from "@/lib/file-download";

function streamBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      const size = 64 * 1024;
      for (let index = 0; index < bytes.length; index += size) controller.enqueue(bytes.subarray(index, index + size));
      controller.close();
    },
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { id } = await ctx.params;
  const attachment = await prisma.attachment.findUnique({ where: { id }, include: { storedFile: true } });
  if (!attachment) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const meta = slotMeta(attachment.slotKey);
  if (attachment.financial || meta.financial) {
    if (!can(user, "ACCOUNTS", "view") && !can(user, attachment.module, "view")) {
      return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
    }
  } else if (!can(user, attachment.module, "view") && !can(user, "DOCUMENTS", "view")) {
    return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  }
  if (!(await visibleFileId(user, attachment.blId))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (attachment.missingNote || !attachment.storedFile) {
    return NextResponse.json({ error: attachment.missingNote || LOST_UPLOAD_MESSAGE }, { status: 404 });
  }
  if (attachment.financial) {
    await writeAudit({
      userId: user.id,
      action: "VIEW",
      entity: "Attachment",
      entityId: id,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: `Opened ${attachment.fileName}`,
    });
  }
  const bytes = new Uint8Array(attachment.storedFile.bytes);
  return new NextResponse(streamBytes(bytes), {
    headers: {
      "Content-Type": attachment.storedFile.mimeType || attachment.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDisposition(attachment.storedFile.mimeType || attachment.mimeType, attachment.fileName, downloadRequested(req.url)),
    },
  });
}
