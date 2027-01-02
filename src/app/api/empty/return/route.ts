import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { saveContainerReturn } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "EMPTY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  try {
    const blId = await saveContainerReturn(user!.id, fields.containerId, {
      dateReturned: fields.dateReturned || "",
      confirmedBy: fields.confirmedBy || "",
      depot: fields.depot || "",
      dropConfirmed: fields.dropConfirmed === "on",
      deadline: fields.deadline || "",
    });
    return respond(req, 200, "Return saved", `/empty/${blId}`);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, `/empty/${fields.blId || ""}`);
    throw error;
  }
}
