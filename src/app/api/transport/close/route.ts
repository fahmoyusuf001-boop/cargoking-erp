import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { closeTrip } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const back = String(form.get("back") || "/transport/month");
  const safe = back.startsWith("/transport") ? back : "/transport/month";
  try {
    await closeTrip(user, String(form.get("tripId") || ""));
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, safe);
    throw error;
  }
  return respond(req, 200, "Trip closed", safe);
}
