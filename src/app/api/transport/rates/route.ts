import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { saveTripRate } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const fields = await (async () => {
    const form = await req.formData();
    return Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  })();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  try {
    const active = fields.action === "deactivate" ? "no" : "yes";
    await saveTripRate(user, { id: fields.id, name: fields.name, amount: fields.amount, active: fields.action === "add" || fields.action === "edit" || fields.action === "restore" || fields.action === "deactivate" ? active : "" });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/transport/rates");
    throw error;
  }
  const message = fields.action === "deactivate" ? "Destination deactivated" : fields.action === "restore" ? "Destination restored" : fields.action === "edit" ? "Rate saved" : "Destination added";
  return respond(req, 200, message, "/transport/rates");
}
