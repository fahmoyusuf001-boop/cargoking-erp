import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { approveAccount, changeAccountEmail, changeRole, deactivateAccount, rejectAccount } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const back = fields.returnTo === "/admin/approvals" ? "/admin/approvals" : "/admin";
  try {
    if (fields.action === "approve") await approveAccount(user, fields.userId);
    else if (fields.action === "reject") await rejectAccount(user, fields.userId, fields.reason || "");
    else if (fields.action === "deactivate") await deactivateAccount(user, fields.userId);
    else if (fields.action === "email") await changeAccountEmail(user, fields.userId, fields.email);
    else if (fields.action === "role") await changeRole(user, fields.userId, fields.role);
    else return respond(req, 400, "Unknown action", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const messages: Record<string, string> = {
    approve: "Account approved",
    reject: "Account rejected",
    deactivate: "Account deactivated",
    email: "Email updated",
    role: "Role updated",
  };
  return respond(req, 200, messages[fields.action] || "Saved", back);
}