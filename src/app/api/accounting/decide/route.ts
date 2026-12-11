import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decidePayment } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  try {
    await decidePayment(user!.id, fields.paymentId, fields.decision === "reject" ? "reject" : "approve", fields.reason || "", fields.overrideReason || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/accounting?tab=approval");
    throw error;
  }
  const message = fields.decision === "reject" ? "Rejected. It is back with Delivery Order." : "Approved";
  return respond(req, 200, message, "/accounting?tab=approval");
}
