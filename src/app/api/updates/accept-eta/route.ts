import { can, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError, acceptPortEta } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!can(user, "CLEARING", "edit") && !isAdmin(user)) return respond(req, 403, "You do not have access to this module", "/");
  const fields = await readFields(req);
  const back = `/updates/${fields.blId}`;
  try {
    await acceptPortEta(user.id, fields.blId);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "ETA set to the port date", back);
}
