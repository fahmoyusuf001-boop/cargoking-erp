import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { deleteCleanupTruck, editCleanupTruck } from "@/server/truck-cleanup";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  const back = "/transport/cleanup";
  try {
    if (fields.action === "delete" || fields.action === "archive" || fields.action === "merge") {
      if (fields.action === "archive") fields.mode = "archive";
      if (fields.action === "merge") fields.mode = "merge";
      await deleteCleanupTruck(user, fields);
    } else {
      await editCleanupTruck(user, fields);
    }
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const ok = fields.action === "delete" ? "Truck deleted" : fields.action === "archive" ? "Truck archived" : fields.action === "merge" ? "Truck merged" : "Truck updated";
  return respond(req, 200, ok, back);
}
