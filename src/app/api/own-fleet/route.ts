import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { canSeeOwnFleetLoads } from "@/lib/permissions";
import { OfficeError } from "@/server/office-store";
import { releaseOwnFleetLoad, reserveOwnFleetLoad } from "@/server/own-fleet-loads";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeOwnFleetLoads(user)) return respond(req, 403, "Own-fleet allocator access is required", "/");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const containerId = String(form.get("containerId") || "");
  try {
    if (action === "reserve") {
      await reserveOwnFleetLoad(user, containerId);
      return respond(req, 200, "Reserved for a CK truck", "/");
    }
    if (action === "release") {
      await releaseOwnFleetLoad(user, containerId);
      return respond(req, 200, "Reservation released", "/");
    }
    return respond(req, 400, "Unknown action", "/");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/");
    console.error("own-fleet reserve failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that reservation", "/");
  }
}
