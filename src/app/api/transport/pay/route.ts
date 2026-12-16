import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { payTrips } from "@/server/transport-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  const form = await req.formData();
  const back = String(form.get("back") || "/transport/month");
  const safe = back.startsWith("/transport") ? back : "/transport/month";
  if (!user) return respond(req, 401, "Sign in required", "/login");
  try {
    await payTrips(user, String(form.get("tripIds") || "").split(","), {
      paidOn: String(form.get("paidOn") || ""),
      method: String(form.get("method") || ""),
      note: String(form.get("note") || ""),
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, safe);
    throw error;
  }
  return respond(req, 200, "Payment recorded. The trip is now on Paid trips.", safe);
}