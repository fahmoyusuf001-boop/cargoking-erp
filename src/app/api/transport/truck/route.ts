import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { registerTruck } from "@/server/transport-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const fields = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  try {
    await registerTruck(user, fields);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/transport");
    throw error;
  }
  return respond(req, 200, "Truck registered", "/transport");
}
