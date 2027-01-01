import { NextResponse } from "next/server";
import { canOverrideReady } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError, setUsdRate } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canOverrideReady(user)) return NextResponse.json({ error: "Only the Owner can change the rate" }, { status: 403 });
  const body = (await req.json()) as { usdToKsh?: number };
  try {
    await setUsdRate(Number(body.usdToKsh));
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
