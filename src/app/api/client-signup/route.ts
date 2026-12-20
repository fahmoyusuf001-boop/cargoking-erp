import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { signupClient } from "@/server/client-portal";

export async function POST(req: Request) {
  if (await getCurrentUser()) return respond(req, 400, "Sign out before requesting another account", "/");
  const fields = await readFields(req);
  try {
    await signupClient({
      name: fields.name || "",
      email: fields.email || "",
      password: fields.password || "",
      phone: fields.phone || "",
      company: fields.company || "",
      follow: fields.follow || "",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/client-signup");
    throw error;
  }
  return respond(req, 200, "Request received. Your account is awaiting approval from Cargoking Express Limited.", "/login?pending=client");
}
