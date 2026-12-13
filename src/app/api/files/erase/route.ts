import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { permanentlyDeleteBill } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  if (!isSuperAdmin(user)) return respond(req, 403, "Only a Super Admin can delete a record", `/updates/${fields.blId || ""}`);
  try {
    await permanentlyDeleteBill(user, fields.blId, fields.reason || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, `/updates/${fields.blId}`);
    throw error;
  }
  return respond(req, 200, "File deleted", "/admin/deleted");
}
