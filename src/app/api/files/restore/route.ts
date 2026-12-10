import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { restoreBill } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  try {
    await restoreBill(user, fields.blId);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/admin/deleted");
    throw error;
  }
  return respond(req, 200, "File restored", "/admin/deleted");
}
