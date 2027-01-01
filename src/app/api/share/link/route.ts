import { NextResponse } from "next/server";
import { safeViewSrc } from "@/lib/file-download";
import { getCurrentUser } from "@/lib/session";
import { signShareToken } from "@/lib/session-token";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const body = await req.json().catch(() => ({})) as { src?: string; name?: string };
  const src = safeViewSrc(body.src || "");
  if (!src) return NextResponse.json({ error: "That file cannot be shared" }, { status: 400 });
  const name = String(body.name || "document.pdf").replace(/[\\/"]/g, "").slice(0, 120) || "document.pdf";
  const token = await signShareToken(user.id, src, name);
  return NextResponse.json({ path: `/api/share/open?token=${encodeURIComponent(token)}` });
}
