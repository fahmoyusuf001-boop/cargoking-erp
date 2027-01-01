import { canSeeFieldLoading } from "@/lib/permissions";
import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { confirmFieldLoading, confirmGateOut, decideGateTruckChange, editFieldLoading, logDoFollowUp, requestGateTruckChange, undoFieldLoading } from "@/server/field-loading";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

function backTo(fields: Record<string, string>, fallback: string): string {
  const back = fields.back || "";
  if (back.startsWith("/field-loading")) return back;
  return fallback;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeFieldLoading(user)) return respond(req, 403, "Field Loading is not on your account", "/");
  const fields = await readFields(req);
  const action = fields.action === "undo" ? "undo"
    : fields.action === "follow-up" ? "follow-up"
    : fields.action === "gate-out" ? "gate-out"
    : fields.action === "truck-change" ? "truck-change"
    : fields.action === "truck-decide" ? "truck-decide"
    : fields.action === "plan" ? "plan"
    : fields.action === "edit" ? "edit"
    : "confirm";
  const fallback = action === "undo" ? "/field-loading?tab=delivered" : action === "gate-out" || action === "truck-change" || action === "truck-decide" || action === "edit" ? "/field-loading?tab=gateout" : action === "follow-up" ? "/field-loading?tab=awaiting" : "/field-loading?tab=pending";
  try {
    if (action === "undo") await undoFieldLoading(user, fields);
    else if (action === "follow-up") await logDoFollowUp(user, fields);
    else if (action === "gate-out") {
      const saved = await confirmGateOut(user, fields);
      const done = saved.delivered ? "Gate Out confirmed. The slip is delivered." : "Gate Out confirmed for the selected container.";
      return respond(req, 200, done, backTo(fields, saved.delivered ? "/field-loading?tab=delivered" : "/field-loading?tab=gateout"));
    } else if (action === "truck-change") {
      await requestGateTruckChange(user, fields);
      return respond(req, 200, "Truck change sent to Admin. The container stays in Awaiting Gate Out with the original truck until it is approved.", backTo(fields, "/field-loading?tab=gateout"));
    } else if (action === "truck-decide") {
      await decideGateTruckChange(user, fields);
      const done = fields.decision === "REJECT" ? "Truck change rejected. The original truck stays." : "Truck change approved. The gate pass now shows the new truck.";
      return respond(req, 200, done, backTo(fields, "/field-loading?tab=gateout"));
    } else if (action === "edit") {
      await editFieldLoading(user, fields);
      return respond(req, 200, "Field Loading details saved. Gate Out status was not changed.", backTo(fields, "/field-loading?tab=gateout"));
    } else {
      const saved = await confirmFieldLoading(user, fields);
      const done = `Loading plan ${saved.reference} saved. Print or download CARGOKING DELIVERY GATE PASS. Confirm Gate Out after loading.`;
      return respond(req, 200, done, "/field-loading?tab=gateout");
    }
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, backTo(fields, fallback));
    throw error;
  }
  const done = action === "undo" ? "Loading confirmation undone" : "Follow-up logged";
  const next = action === "undo" ? "/field-loading?tab=delivered" : "/field-loading?tab=awaiting";
  return respond(req, 200, done, backTo(fields, next));
}
