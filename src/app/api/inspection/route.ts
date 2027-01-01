import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decideInspectionChange, markInspectionAlertAction, requestInspectionChange, saveTruckInspection } from "@/server/truck-inspection";
import { guardFormPost } from "@/server/form-submit-guard";

function back(form: FormData, fallback: string) {
  const next = String(form.get("back") || "").trim();
  return next.startsWith("/inspection") || next.startsWith("/admin") ? next : fallback;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const dest = back(form, "/inspection");
  try {
    if (action === "save") {
      const row = await saveTruckInspection(user, form);
      return respond(req, 200, `${row.plate} inspection saved`, `/inspection/${row.id}`);
    }
    if (action === "action-taken") {
      await markInspectionAlertAction(user, String(form.get("alertId") || ""), String(form.get("note") || ""));
      return respond(req, 200, "Action taken saved", dest);
    }
    if (action === "change-request") {
      const kind = String(form.get("kind") || "") === "EDIT" ? "EDIT" : "DELETE";
      await requestInspectionChange(user, String(form.get("inspectionId") || ""), kind, String(form.get("reason") || ""));
      return respond(req, 200, "Change requested, waiting for Super Admin", dest);
    }
    if (action === "decide-change") {
      await decideInspectionChange(user, String(form.get("requestId") || ""), String(form.get("decision") || "") === "reject" ? "reject" : "approve");
      return respond(req, 200, "Inspection change decided", "/admin/approvals");
    }
    return respond(req, 400, "Unknown action", dest);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, action === "save" ? "/inspection/new" : dest);
    console.error("inspection action failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that inspection", dest);
  }
}
