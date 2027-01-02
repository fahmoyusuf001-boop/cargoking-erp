import { denyUnless } from "@/lib/permissions";
import { amountOrZero, type MoneyCurrency } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { createExtra, submitExtra } from "@/server/flow-store";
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
    if (!fields.paymentId && fields.confirmAdditional !== "on") throw new OfficeError("Tick that this is an additional charge");
    if (fields.paymentId) {
      const blId = await submitExtra(user!.id, fields.paymentId);
      return respond(req, 200, "Extra charge sent to Accounts", `/delivery/${blId}`);
    }
    const id = await createExtra(
      user!.id,
      fields.blId,
      fields.chargeType,
      fields.description || "",
      amountOrZero(fields.amount),
      (fields.currency === "USD" ? "USD" : "KSH") as MoneyCurrency,
    );
    return respond(req, 200, "Add the invoice, then send it", `/delivery/${fields.blId}?extra=${id}`);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, `/delivery/${fields.blId}`);
    throw error;
  }
}
