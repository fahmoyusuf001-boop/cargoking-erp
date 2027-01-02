import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { applyContainerDeposit, editContainerDeposit, markDepositRefunded } from "@/server/deposits";
import { guardFormPost } from "@/server/form-submit-guard";

function backTo(value: string | undefined, fallback: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const fields = await readFields(req);
  const back = backTo(fields.returnTo, "/delivery?tab=deposits");
  if (!user) return respond(req, 401, "Sign in required", "/login");
  try {
    if (fields.action === "answer") {
      const denied = denyUnless(user, "DELIVERY", "edit");
      if (denied) return respond(req, denied.status, denied.body.error, back);
      await applyContainerDeposit(user, fields.blId, {
        answer: fields.depositAnswer === "yes" || fields.depositAnswer === "no" ? fields.depositAnswer : "",
        shippingLine: fields.depositShippingLine,
        amount: fields.depositAmount,
        currency: fields.depositCurrency,
        approvedBy: fields.depositApprovedBy,
        paidOn: fields.depositPaidOn,
      });
    } else if (fields.action === "edit") {
      await editContainerDeposit(user, fields.id, fields);
    } else if (fields.action === "refund") {
      await markDepositRefunded(user, fields.id, fields);
    } else {
      return respond(req, 400, "Unknown action", back);
    }
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const message = fields.action === "refund" ? "Deposit marked refunded" : fields.action === "edit" ? "Deposit updated" : "Container deposit saved";
  return respond(req, 200, message, back);
}
