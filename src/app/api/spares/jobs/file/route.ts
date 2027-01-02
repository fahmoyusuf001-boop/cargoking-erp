import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { spareJobPhoto, spareJobSignatureImage, spareOldPartPhoto } from "@/server/spares-jobs";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const url = new URL(req.url);
  try {
    if (url.searchParams.get("photo")) {
      const photo = await spareJobPhoto(user, url.searchParams.get("photo") || "");
      return new NextResponse(Buffer.from(photo.bytes), { headers: { "Content-Type": photo.mime || "image/jpeg" } });
    }
    if (url.searchParams.get("sign")) {
      const sig = await spareJobSignatureImage(user, url.searchParams.get("sign") || "");
      return new NextResponse(Buffer.from(sig.imageBytes || []), { headers: { "Content-Type": sig.imageMime || "image/png" } });
    }
    if (url.searchParams.get("old")) {
      const line = await spareOldPartPhoto(user, url.searchParams.get("old") || "");
      return new NextResponse(Buffer.from(line.oldPartPhotoBytes || []), { headers: { "Content-Type": line.oldPartPhotoMime || "image/jpeg" } });
    }
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "File not found";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
