import { denyUnless } from "@/lib/permissions";
import { amountOrZero, type MoneyCurrency } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { savePluggingCharge } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const back = `/accounting/${fields.blId}`;
  try {
    await savePluggingCharge(user!.id, fields.blId, amountOrZero(fields.amount), (fields.currency === "USD" ? "USD" : "KSH") as MoneyCurrency);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Plugging charge recorded", back);
}
