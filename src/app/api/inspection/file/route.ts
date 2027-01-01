import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { inspectionItemPhoto } from "@/server/truck-inspection";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const itemId = new URL(req.url).searchParams.get("item") || "";
  try {
    const item = await inspectionItemPhoto(user, itemId);
    return new NextResponse(new Uint8Array(item.photoBytes || []), { headers: { "Content-Type": item.photoMime || "image/jpeg" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Photo not found";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
