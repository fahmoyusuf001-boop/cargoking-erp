import { NextResponse } from "next/server";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { setDeliveryShippingLine } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const body = (await req.json()) as { blId?: string; name?: string };
  try {
    await setDeliveryShippingLine(user!.id, body.blId || "", body.name || "");
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
