import { denyUnless } from "@/lib/permissions";
import { amountOrZero, type MoneyCurrency } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { submitDoPayment } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const back = `/delivery/${fields.blId}`;
  try {
    await submitDoPayment(user!.id, fields.blId, amountOrZero(fields.amount), (fields.currency === "USD" ? "USD" : "KSH") as MoneyCurrency);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Payment requested. It is with Accounts.", "/delivery?tab=approval");
}
