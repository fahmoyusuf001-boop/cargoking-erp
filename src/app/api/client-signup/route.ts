import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { signupClient } from "@/server/client-portal";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  if (await getCurrentUser()) return respond(req, 400, "Sign out before requesting another account", "/");
  const fields = await readFields(req);
  try {
    await signupClient({
      name: fields.name || "",
      email: fields.email || "",
      password: fields.password || "",
      phone: fields.phone || "",
      company: fields.company || "",
      follow: fields.follow || fields.requestedScopeNote || "",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/client-signup");
    throw error;
  }
  return respond(req, 200, "Request submitted", "/client-signup?submitted=1");
}
