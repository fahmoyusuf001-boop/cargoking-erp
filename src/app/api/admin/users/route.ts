import { SUPER_ADMIN_USER_MESSAGE, isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { setDepositRefundGrant } from "@/server/deposits";
import { setTransportPayGrant } from "@/server/transport-store";
import { addUserRole, approveAccount, changeAccountEmail, deactivateAccount, reassignClients, rejectAccount, removeUserRole, setClientAssignments, setUpdatesEditor } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const checked = (prefix: string) =>
    [...form.entries()].filter(([key, value]) => key.startsWith(prefix) && value === "yes").map(([key]) => key.slice(prefix.length));
  const back = fields.returnTo === "/admin/approvals" ? "/admin/approvals" : "/admin";
  if (!isSuperAdmin(user)) return respond(req, 403, SUPER_ADMIN_USER_MESSAGE, back);
  try {
    if (fields.action === "approve") {
      await approveAccount(user, fields.userId, {
        roles: checked("role_"),
        updatesClients: [...checked("updates_"), fields.updatesExtra || ""].filter(Boolean),
        deliveryClients: [...checked("delivery_"), fields.deliveryExtra || ""].filter(Boolean),
      });
    }
    else if (fields.action === "reject") await rejectAccount(user, fields.userId, fields.reason || "");
    else if (fields.action === "deactivate") await deactivateAccount(user, fields.userId);
    else if (fields.action === "email") await changeAccountEmail(user, fields.userId, fields.email);
    else if (fields.action === "add-role") {
      if (!fields.role) return respond(req, 400, "Choose a role", back);
      await addUserRole(user, fields.userId, fields.role);
    }
    else if (fields.action === "remove-role") await removeUserRole(user, fields.userId, fields.role);
    else if (fields.action === "clients") await setClientAssignments(user, fields.userId, [...checked("updates_"), fields.updatesExtra || ""].filter(Boolean), [...checked("delivery_"), fields.deliveryExtra || ""].filter(Boolean), [...checked("customs_"), fields.customsExtra || ""].filter(Boolean));
    else if (fields.action === "reassign") await reassignClients(user, fields.userId, fields.toUserId);
    else if (fields.action === "updates-editor") await setUpdatesEditor(user, fields.userId, fields.enabled === "1");
    else if (fields.action === "deposit-refunds") await setDepositRefundGrant(user, fields.role, fields.enabled === "1");
    else if (fields.action === "transport-pay") await setTransportPayGrant(user, fields.role, fields.enabled === "1");
    else return respond(req, 400, "Unknown action", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    console.error(`admin users ${fields.action || "unknown"} failed`, error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that change", back);
  }
  const messages: Record<string, string> = {
    approve: "Account approved",
    reject: "Account rejected",
    deactivate: "Account deactivated",
    email: "Email updated",
    "add-role": "Role added",
    "remove-role": "Role removed",
    clients: "Clients saved",
    reassign: "Clients reassigned",
    "updates-editor": "Updates editor updated",
    "deposit-refunds": "Deposit refunds permission updated",
    "transport-pay": "Transport payment permission updated",
  };
  return respond(req, 200, messages[fields.action] || "Saved", back);
}