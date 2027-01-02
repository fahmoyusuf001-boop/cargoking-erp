import { denyUnless } from "@/lib/permissions";
import { amountOrZero, type MoneyCurrency } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { submitDoPayment } from "@/server/flow-store";
import { InvoiceCheckHold } from "@/server/shipping-invoice";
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
    await submitDoPayment(
      user!.id,
      fields.blId,
      amountOrZero(fields.amount),
      (fields.currency === "USD" ? "USD" : "KSH") as MoneyCurrency,
      fields.proceedAnyway === "1" || fields.proceedAnyway === "true" || fields.proceedAnyway === "on",
    );
  } catch (error) {
    if (error instanceof InvoiceCheckHold) return respond(req, error.status, error.message, back, { check: error.check });
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Payment requested. It is with Accounts.", "/delivery?tab=approval");
}
