import { NextResponse } from "next/server";
import { readFields, respond } from "@/lib/http";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { AppError, addCharge } from "@/server/mutations";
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
    await addCharge(user!, id, await readFields(req));
  } catch (error) {
    if (error instanceof AppError) return respond(req, error.status, error.message, `/bls/${id}`);
    throw error;
  }
  return respond(req, 200, "Charge saved", `/bls/${id}`);
}
