import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decideBulkDelete } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const form = await req.formData();
  const back = "/admin/deleted";
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!isSuperAdmin(user)) return respond(req, 403, "Only a Super Admin can decide a delete request", back);
  try {
    const decision = String(form.get("decision") || "");
    const count = await decideBulkDelete(user, String(form.get("requestId") || ""), decision, String(form.get("reason") || ""));
    return respond(req, 200, decision === "approve" ? `Permanently deleted ${count} file${count === 1 ? "" : "s"}` : "Bulk delete rejected", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
