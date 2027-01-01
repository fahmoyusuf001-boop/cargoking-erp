import { NextResponse } from "next/server";
import { canCorrectFinalDestination } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError, saveFinalDestinationTown } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canCorrectFinalDestination(user)) return NextResponse.json({ error: "Only Admin or the Updates team can correct Final Destination Town" }, { status: 403 });
  const body = (await req.json()) as { blId?: string; finalDestinationTown?: string };
  try {
    const saved = await saveFinalDestinationTown(user.id, String(body.blId || ""), String(body.finalDestinationTown || ""));
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
