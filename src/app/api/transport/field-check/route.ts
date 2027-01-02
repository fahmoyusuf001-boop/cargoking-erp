import { canSeeTransportFieldCheck } from "@/lib/permissions";
import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { recordFieldCheck, undoFieldCheck } from "@/server/field-check";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeTransportFieldCheck(user)) return respond(req, 403, "Transport is not on your account", "/");
  const fields = await readFields(req);
  const undo = fields.action === "undo";
  try {
    if (undo) await undoFieldCheck(user, fields);
    else await recordFieldCheck(user, fields);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, undo ? "/transport/field-loading?tab=recorded" : "/transport/field-loading");
    throw error;
  }
  return respond(req, 200, undo ? "Recording undone" : "Recorded by Transport", undo ? "/transport/field-loading" : "/transport/field-loading?tab=recorded");
}
