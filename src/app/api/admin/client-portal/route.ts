import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { approveClientPortal, deleteClientPortalAccount, rejectClientPortal, setClientPortalSuspended, updateClientPortalScope } from "@/server/client-portal";

function ids(fields: Record<string, string>, prefix: string): string[] {
  return Object.entries(fields).filter(([key, value]) => key.startsWith(prefix) && value === "yes").map(([key]) => key.slice(prefix.length));
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in", "/login");
  if (!user.roleKeys.includes("OWNER") && !user.roleKeys.includes("SUPER_ADMIN") && !user.permissions.ADMIN?.edit) {
    return respond(req, 403, "Only an admin can manage client portal accounts", "/");
  }
  const fields = await readFields(req);
  const back = "/admin/client-portal";
  try {
    if (fields.action === "approve") await approveClientPortal(user, fields.userId || "", ids(fields, "client_"), ids(fields, "consignee_"));
    else if (fields.action === "reject") await rejectClientPortal(user, fields.userId || "");
    else if (fields.action === "scope") await updateClientPortalScope(user, fields.userId || "", ids(fields, "client_"), ids(fields, "consignee_"));
    else if (fields.action === "suspend") await setClientPortalSuspended(user, fields.userId || "", true);
    else if (fields.action === "restore") await setClientPortalSuspended(user, fields.userId || "", false);
    else if (fields.action === "delete") await deleteClientPortalAccount(user, fields.userId || "");
    else throw new OfficeError("Unknown action");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const message = fields.action === "delete" ? "Client portal account deleted." : fields.action === "scope" ? "Access saved." : "Client portal account updated.";
  return respond(req, 200, message, back);
}
