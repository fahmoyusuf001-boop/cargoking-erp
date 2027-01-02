import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { bulkDeleteFiles, bulkDeleteMode } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const form = await req.formData();
  const back = String(form.get("back") || "/updates");
  const safeBack = back.startsWith("/updates") ? back : "/updates";
  if (!user || !bulkDeleteMode(user)) return respond(req, 403, "Only an admin can delete files from this list", safeBack);
  const ids = form.getAll("blId").map((value) => String(value));
  try {
    const result = await bulkDeleteFiles(user, ids, String(form.get("confirm") || ""), String(form.get("reason") || ""));
    const message = result.mode === "erase" ? `Permanently deleted ${result.count} file${result.count === 1 ? "" : "s"}` : `Delete requested for ${result.count} file${result.count === 1 ? "" : "s"}`;
    return respond(req, 200, message, result.mode === "erase" ? "/admin/deleted" : safeBack);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, safeBack);
    throw error;
  }
}
