import { denyUnless } from "@/lib/permissions";
import { amountOrZero } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { recordDoPaid, recordExtraPaid } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const back = `/delivery/${fields.blId}`;
  try {
    if (fields.paymentId) {
      await recordExtraPaid(user!, fields.paymentId, amountOrZero(fields.paidAmount), fields.paidAt || "");
      return respond(req, 200, "Extra charge paid.", back);
    }
    await recordDoPaid(user!, fields.blId, amountOrZero(fields.paidAmount), fields.paidAt || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Payment recorded. The file is on D.O Status.", "/delivery?tab=status");
}
