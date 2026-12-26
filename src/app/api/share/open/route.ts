import { NextResponse } from "next/server";
import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { readShareToken } from "@/lib/session-token";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const token = new URL(req.url).searchParams.get("token") || "";
  const share = await readShareToken(token);
  if (!share || share.uid !== user.id) return NextResponse.json({ error: "This link has expired" }, { status: 403 });
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(share.src) } });
}
