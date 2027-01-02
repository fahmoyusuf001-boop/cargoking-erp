import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { undoDoPaid } from "@/server/flow-store";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || (!isAdmin(user) && !isSuperAdmin(user))) return respond(req, 403, "Only an admin can undo DO Paid", "/accounting/shipping-due?view=paid");
  const form = await req.formData();
  const blId = String(form.get("blId") || "");
  const reason = String(form.get("reason") || "");
  try {
    await undoDoPaid(user, blId, reason);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/accounting/shipping-due?view=paid");
    throw error;
  }
  return respond(req, 200, "DO Paid undone. The charge is due again.", "/accounting/shipping-due?view=paid");
}
