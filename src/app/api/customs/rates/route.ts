import { NextResponse } from "next/server";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { getCustomsRates, saveCustomsRates } from "@/server/customs";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  return NextResponse.json({ entries: await getCustomsRates(), editable: isAdmin(user) || isSuperAdmin(user) });
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const body = await req.json() as { entries?: unknown };
  try {
    await saveCustomsRates(user, Array.isArray(body.entries) ? body.entries : []);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
