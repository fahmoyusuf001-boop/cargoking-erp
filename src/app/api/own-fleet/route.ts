import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { canSeeOwnFleetLoads } from "@/lib/permissions";
import { OfficeError } from "@/server/office-store";
import { releaseOwnFleetLoad, reserveOwnFleetLoad } from "@/server/own-fleet-loads";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canSeeOwnFleetLoads(user)) return respond(req, 403, "Own-fleet allocator access is required", "/");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const containerId = String(form.get("containerId") || "");
  const station = String(form.get("station") || "").trim();
  const back = station && station !== "all" ? `/?station=${encodeURIComponent(station)}` : "/";
  try {
    if (action === "reserve") {
      await reserveOwnFleetLoad(user, containerId);
      return respond(req, 200, "Reserved for a CK truck", back);
    }
    if (action === "release") {
      await releaseOwnFleetLoad(user, containerId);
      return respond(req, 200, "Reservation released", back);
    }
    return respond(req, 400, "Unknown action", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    console.error("own-fleet reserve failed", error instanceof Error ? error.message : error);
    return respond(req, 500, "Could not save that reservation", back);
  }
}
