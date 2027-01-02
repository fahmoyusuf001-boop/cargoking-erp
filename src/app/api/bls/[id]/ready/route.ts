import { NextResponse } from "next/server";
import { readFields, respond } from "@/lib/http";
import { assertReadyAction } from "@/lib/ready-gate";
import { getCurrentUser } from "@/lib/session";
import { AppError, readyAction } from "@/server/mutations";
import { loadRecord } from "@/server/queries";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return guardFormPost(req, () => guardedPost(req, ctx));
}

async function guardedPost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { id } = await ctx.params;
  const fields = await readFields(req);
  const loaded = await loadRecord(user, id);
  if (!loaded) return NextResponse.json({ error: "BL not found" }, { status: 404 });
  const action = (fields.action || "ready") as "ready" | "close" | "override-ready" | "override-close";
  const decision = assertReadyAction({
    user,
    missingKeys: loaded.full.missing.map((item) => item.key),
    action,
    reason: fields.reason,
  });
  if (!decision.ok) return NextResponse.json({ error: decision.error }, { status: decision.status });
  try {
    await readyAction(user, id, action, fields.reason);
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
  return respond(req, 200, "Saved", `/bls/${id}`);
}
