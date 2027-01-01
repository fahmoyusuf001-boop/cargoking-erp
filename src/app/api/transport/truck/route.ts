import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { registerTruck, updateTruckRegistry } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  try {
    if (fields.action === "edit" || fields.action === "deactivate" || fields.action === "activate") await updateTruckRegistry(user, fields);
    else await registerTruck(user, fields);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/transport");
    throw error;
  }
  return respond(req, 200, fields.action === "deactivate" ? "Truck deactivated" : fields.action === "activate" ? "Truck activated" : fields.action === "edit" ? "Truck updated" : "Truck registered", "/transport");
}
