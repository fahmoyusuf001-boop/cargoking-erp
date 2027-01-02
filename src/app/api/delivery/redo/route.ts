import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { redoPayment } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  try {
    const blId = await redoPayment(user!.id, fields.paymentId);
    return respond(req, 200, "Back on Pending Payment. Start the charge again.", `/delivery/${blId}`);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/delivery?tab=rejected");
    throw error;
  }
}
