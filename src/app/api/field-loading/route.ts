import { canSeeFieldLoading } from "@/lib/permissions";
import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { confirmFieldLoading, undoFieldLoading } from "@/server/field-loading";
import { OfficeError } from "@/server/office-store";

function backTo(fields: Record<string, string>, fallback: string): string {
  const back = fields.back || "";
  if (back.startsWith("/field-loading")) return back;
  return fallback;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeFieldLoading(user)) return respond(req, 403, "Field Loading is not on your account", "/");
  const fields = await readFields(req);
  const undo = fields.action === "undo";
  try {
    if (undo) await undoFieldLoading(user, fields);
    else await confirmFieldLoading(user, fields);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, backTo(fields, undo ? "/field-loading?tab=delivered" : "/field-loading"));
    throw error;
  }
  return respond(req, 200, undo ? "Loading confirmation undone" : "Marked loaded", backTo(fields, undo ? "/field-loading" : "/field-loading?tab=delivered"));
}
