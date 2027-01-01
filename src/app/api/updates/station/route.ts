import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError, saveClearanceStation } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "CLEARING", "edit")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const body = (await req.json()) as { blId?: string; station?: string; other?: string };
  try {
    await saveClearanceStation(user.id, String(body.blId || ""), String(body.station || ""), String(body.other || ""));
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
