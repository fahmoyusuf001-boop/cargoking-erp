import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { approveAccount, changeRole } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  try {
    if (fields.action === "approve") await approveAccount(user, fields.userId);
    else await changeRole(user, fields.userId, fields.role);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/admin");
    throw error;
  }
  return respond(req, 200, fields.action === "approve" ? "Account approved" : "Role updated", "/admin");
}