import { canConfirmVesselArrival } from "@/lib/permissions";
import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { setVesselArrival } from "@/server/vessel-arrival";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!canConfirmVesselArrival(user)) return respond(req, 403, "Confirming vessel arrival needs Updates, Operations, Admin, or Super Admin.", "/");
  const fields = await readFields(req);
  const back = (fields.back || "").startsWith("/updates/") || (fields.back || "").startsWith("/bls/") ? fields.back : `/updates/${fields.blId || ""}`;
  try {
    await setVesselArrival(user, fields.blId || "", fields.arrived === "yes");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, fields.arrived === "yes" ? "Vessel marked arrived at Mombasa" : "Vessel arrival cleared", back);
}
