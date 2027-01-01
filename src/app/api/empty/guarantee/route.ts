import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { logGuaranteeDownload } from "@/server/transport-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL(req.url);
  try {
    const file = await logGuaranteeDownload(user, url.searchParams.get("bl") || "", url.searchParams.get("truck") || "", url.searchParams.get("share") === "1" ? "shared" : "downloaded");
    return new NextResponse(new Uint8Array(file.storedFile!.bytes), {
      headers: {
        "Content-Type": file.storedFile!.mimeType || "application/pdf",
        "Content-Disposition": contentDisposition(file.storedFile!.mimeType || "application/pdf", file.fileName, downloadRequested(req.url)),
      },
    });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
