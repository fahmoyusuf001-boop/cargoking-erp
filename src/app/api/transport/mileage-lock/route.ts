import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { addDriverMileageLock, removeDriverMileageLock } from "@/server/driver-mileage-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const back = "/transport/cleanup";
  try {
    if (fields.action === "remove") {
      await removeDriverMileageLock(user, fields.id || "");
      return respond(req, 200, "Driver Mileage lock removed.", back);
    }
    await addDriverMileageLock(user, fields.name || "");
    return respond(req, 200, "Driver Mileage locked for that owner.", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
