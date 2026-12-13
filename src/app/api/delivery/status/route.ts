import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { saveDoStatus } from "@/server/flow-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "DELIVERY", "edit");
  if (denied) return respond(req, denied.status, denied.body.error, "/login");
  const fields = await readFields(req);
  const back = `/delivery/${fields.blId}?tab=status`;
  try {
    await saveDoStatus(user!, fields.blId, {
      paid: fields.paid === "on",
      paidAt: fields.paidAt || "",
      lodged: fields.lodged === "on",
      telexConfirmed: fields.telexConfirmed === "on",
      telexConfirmedBy: fields.telexConfirmedBy || "",
      issued: fields.issued === "on",
      doExpiry: fields.doExpiry || "",
      guaranteeExpiry: fields.guaranteeExpiry || "",
      guaranteeNumber: fields.guaranteeNumber || "",
      guaranteeDepot: fields.guaranteeDepot || "",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "DO status saved", back);
}
