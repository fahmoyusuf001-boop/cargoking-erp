import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { isAdmin } from "@/lib/permissions";
import { OfficeError } from "@/server/office-store";
import { saveOwnFleetSettings, saveOwnFleetTruckOwners, setOwnFleetAlertEmail, setOwnFleetAllocator } from "@/server/own-fleet-loads";
import { guardFormPost } from "@/server/form-submit-guard";

function destinationRulesFromForm(form: FormData) {
  const names = form.getAll("destName").map((value) => String(value));
  return names.map((name, index) => ({
    name,
    anyWeight: String(form.get(`destAny_${index}`) || "") === "1",
    weightThresholdKg: String(form.get(`destKg_${index}`) || ""),
  })).filter((row) => row.name.trim());
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!isAdmin(user)) return respond(req, 403, "Only an admin can change this", "/");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  try {
    if (action === "allocator") {
      await setOwnFleetAllocator(user, String(form.get("userId") || ""), String(form.get("enabled") || "") === "1");
      return respond(req, 200, "Own-fleet allocator updated", "/admin");
    }
    if (action === "alert-email") {
      await setOwnFleetAlertEmail(user, String(form.get("userId") || ""), String(form.get("alertEmail") || ""));
      return respond(req, 200, "Extra alert email saved", "/admin");
    }
    if (action === "settings") {
      const extra = String(form.get("newDestination") || "").trim();
      const destinations = destinationRulesFromForm(form);
      if (extra) destinations.push({ name: extra, anyWeight: String(form.get("newAnyWeight") || "") === "1", weightThresholdKg: String(form.get("newWeightKg") || "25000") });
      await saveOwnFleetSettings(user, { destinations });
      return respond(req, 200, "Own-fleet destinations saved", "/admin");
    }
    if (action === "truck-owners") {
      await saveOwnFleetTruckOwners(user, String(form.get("allowedTruckOwners") || ""));
      return respond(req, 200, "Reserved truck owners saved", "/admin");
    }
    return respond(req, 400, "Unknown action", "/admin");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/admin");
    console.error("own-fleet admin failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that change", "/admin");
  }
}
