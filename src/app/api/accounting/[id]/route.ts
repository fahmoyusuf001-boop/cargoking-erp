import { NextResponse } from "next/server";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { saveStatement } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return guardFormPost(req, () => guardedPost(req, ctx));
}

async function guardedPost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const { id } = await ctx.params;
  try {
    await saveStatement(user!, id, await req.json());
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
