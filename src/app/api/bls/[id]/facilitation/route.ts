import { NextResponse } from "next/server";
import { readFields, respond } from "@/lib/http";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { AppError, addFacilitation } from "@/server/mutations";
import { loadRecord } from "@/server/queries";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const { id } = await ctx.params;
  const loaded = await loadRecord(user!, id);
  if (!loaded) return NextResponse.json({ error: "BL not found" }, { status: 404 });
  return NextResponse.json({ facilitation: loaded.full.facilitation });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return guardFormPost(req, () => guardedPost(req, ctx));
}

async function guardedPost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const { id } = await ctx.params;
  const fields = await readFields(req);
  try {
    await addFacilitation(user!, id, fields);
  } catch (error) {
    if (error instanceof AppError) return respond(req, error.status, error.message, `/bls/${id}`);
    throw error;
  }
  return respond(req, 200, "Facilitation saved", `/bls/${id}`);
}
