import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { saveDoStatus } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const back = fields.issued === "on" ? "/delivery?tab=issued" : `/delivery/${fields.blId}?tab=status`;
  try {
    const telex = fields.telexAnswer === "yes" || fields.telexAnswer === "no" ? fields.telexAnswer : "";
    await saveDoStatus(user!, fields.blId, {
      paid: fields.paid === "on",
      paidAt: fields.paidAt || "",
      lodged: fields.lodged === "on",
      telex,
      telexConfirmedBy: fields.telexConfirmedBy || "",
      telexAskedWho: fields.telexAskedWho || "",
      telexFollowUp: fields.telexFollowUp || fields.telexFollowUpId || "",
      telexFollowUpId: fields.telexFollowUpId || "",
      issued: fields.issued === "on",
      doExpiry: fields.doExpiry || "",
      guaranteeExpiry: fields.guaranteeExpiry || "",
      guaranteeNumber: fields.guaranteeNumber || "",
      guaranteeDepot: fields.guaranteeDepot || "",
      depositAnswer: fields.depositAnswer === "yes" || fields.depositAnswer === "no" ? fields.depositAnswer : "",
      depositShippingLine: fields.depositShippingLine || "",
      depositAmount: fields.depositAmount || "",
      depositCurrency: fields.depositCurrency || "",
      depositApprovedBy: fields.depositApprovedBy || "",
      depositPaidOn: fields.depositPaidOn || "",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, fields.issued === "on" ? "DO issued. The file is on D.O Issued." : "DO status saved", back);
}
