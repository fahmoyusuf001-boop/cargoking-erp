import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { recordTrip } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  let warning: string | null = null;
  try {
    const saved = await recordTrip(user, fields);
    warning = saved.warning;
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/transport/trip");
    throw error;
  }
  const next = warning ? `/transport/month?warn=${encodeURIComponent(warning)}` : "/transport/month";
  return respond(req, 200, "Trip recorded", next);
}
