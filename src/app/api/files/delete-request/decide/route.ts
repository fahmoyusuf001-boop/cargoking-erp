import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { approveBillDeletion, refuseBillDeletion } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  if (!isSuperAdmin(user)) return respond(req, 403, "Only a Super Admin can decide a delete request", "/admin/deleted");
  try {
    if (fields.decision === "refuse") await refuseBillDeletion(user, fields.requestId, fields.reason || "");
    else await approveBillDeletion(user, fields.requestId);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/admin/deleted");
    throw error;
  }
  return respond(req, 200, fields.decision === "refuse" ? "Delete request refused" : "File deleted", "/admin/deleted");
}
