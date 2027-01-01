import { readFields, respond } from "@/lib/http";
import { bodyTouchesMoney, can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { AppError, updateBl } from "@/server/mutations";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return guardFormPost(req, () => guardedPost(req, ctx));
}

async function guardedPost(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await ctx.params;
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  if (bodyTouchesMoney(fields) && !can(user, "ACCOUNTS", "edit")) {
    return respond(req, 403, "You do not have access to this module", `/bls/${id}`, { module: "ACCOUNTS" });
  }
  try {
    await updateBl(user, id, fields);
  } catch (error) {
    if (error instanceof AppError) return respond(req, error.status, error.message, `/bls/${id}`);
    throw error;
  }
  return respond(req, 200, "BL updated", `/bls/${id}`);
}
