import { denyUnless } from "@/lib/permissions";
import { paymentDecision } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decidePayment } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const decision = paymentDecision(fields.decision);
  if (!decision) return respond(req, 400, "Choose approve or reject", "/accounting?tab=approval");
  try {
    await decidePayment(user!.id, fields.paymentId, decision, fields.reason || "", fields.overrideReason || "", fields.invoiceAck === "1" || fields.invoiceAck === "true" || fields.invoiceAck === "on");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/accounting?tab=approval");
    throw error;
  }
  const message = decision === "reject" ? "Rejected. It is back with Delivery Order." : "Approved";
  return respond(req, 200, message, "/accounting?tab=approval");
}
