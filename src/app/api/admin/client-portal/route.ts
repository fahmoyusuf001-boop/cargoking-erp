import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { addPortalMainClient, approveClientPortal, deleteClientPortalAccount, rejectClientPortal, setClientPortalSuspended, updateClientPortalScope } from "@/server/client-portal";
import { guardFormPost } from "@/server/form-submit-guard";

function mainClients(fields: Record<string, string>): string[] {
  return Object.entries(fields)
    .filter(([key, value]) => key.startsWith("main_") && value === "yes")
    .map(([key]) => decodeURIComponent(key.slice("main_".length)));
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in", "/login");
  if (!user.roleKeys.includes("OWNER") && !user.roleKeys.includes("SUPER_ADMIN") && !user.permissions.ADMIN?.edit) {
    return respond(req, 403, "Only an admin can manage client portal accounts", "/");
  }
  const fields = await readFields(req);
  const back = "/admin/client-portal";
  try {
    if (fields.action === "approve") await approveClientPortal(user, fields.userId || "", mainClients(fields));
    else if (fields.action === "add-main-client") await addPortalMainClient(user, fields.mainClient || "");
    else if (fields.action === "reject") await rejectClientPortal(user, fields.userId || "");
    else if (fields.action === "scope") await updateClientPortalScope(user, fields.userId || "", mainClients(fields));
    else if (fields.action === "suspend") await setClientPortalSuspended(user, fields.userId || "", true);
    else if (fields.action === "restore") await setClientPortalSuspended(user, fields.userId || "", false);
    else if (fields.action === "delete") await deleteClientPortalAccount(user, fields.userId || "");
    else throw new OfficeError("Unknown action");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const message = fields.action === "delete" ? "Client portal account deleted." : fields.action === "scope" ? "Access saved." : fields.action === "add-main-client" ? "Main client added." : "Client portal account updated.";
  return respond(req, 200, message, back);
}
