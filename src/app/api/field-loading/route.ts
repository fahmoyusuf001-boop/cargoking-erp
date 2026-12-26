import { canSeeFieldLoading } from "@/lib/permissions";
import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { confirmFieldLoading, confirmGateOut, logDoFollowUp, undoFieldLoading } from "@/server/field-loading";
import { OfficeError } from "@/server/office-store";

function backTo(fields: Record<string, string>, fallback: string): string {
  const back = fields.back || "";
  if (back.startsWith("/field-loading")) return back;
  return fallback;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeFieldLoading(user)) return respond(req, 403, "Field Loading is not on your account", "/");
  const fields = await readFields(req);
  const action = fields.action === "undo" ? "undo" : fields.action === "follow-up" ? "follow-up" : fields.action === "gate-out" ? "gate-out" : fields.action === "plan" ? "plan" : "confirm";
  const fallback = action === "undo" ? "/field-loading?tab=delivered" : action === "gate-out" ? "/field-loading?tab=gateout" : action === "follow-up" ? "/field-loading?tab=awaiting" : "/field-loading?tab=pending";
  try {
    if (action === "undo") await undoFieldLoading(user, fields);
    else if (action === "follow-up") await logDoFollowUp(user, fields);
    else if (action === "gate-out") {
      const saved = await confirmGateOut(user, fields);
      const done = saved.delivered ? "Gate Out confirmed. The slip is delivered." : "Gate Out confirmed for the selected container.";
      return respond(req, 200, done, backTo(fields, saved.delivered ? "/field-loading?tab=delivered" : "/field-loading?tab=gateout"));
    } else {
      const saved = await confirmFieldLoading(user, fields);
      const done = `Loading plan ${saved.reference} saved. Print or download CARGOKING DELIVERY GATE PASS. Confirm Gate Out after loading.`;
      return respond(req, 200, done, backTo(fields, "/field-loading?tab=gateout"));
    }
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, backTo(fields, fallback));
    throw error;
  }
  const done = action === "undo" ? "Loading confirmation undone" : "Follow-up logged";
  const next = action === "undo" ? "/field-loading?tab=delivered" : "/field-loading?tab=awaiting";
  return respond(req, 200, done, backTo(fields, next));
}
