import { denyUnless } from "@/lib/permissions";
import { amountOrZero, type MoneyCurrency } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { checkShippingInvoice } from "@/server/shipping-invoice";
import { NextResponse } from "next/server";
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
    if (!fields.blId) throw new OfficeError("BL is required");
    const check = await checkShippingInvoice({
      blId: fields.blId,
      amount: amountOrZero(fields.amount),
      currency: (fields.currency === "USD" ? "USD" : "KSH") as MoneyCurrency,
    });
    return NextResponse.json({ ok: true, check });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
