import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { signupAccount } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  if (await getCurrentUser()) return respond(req, 400, "Sign out before creating another account", "/");
  const fields = await readFields(req);
  try {
    await signupAccount({
      name: fields.name || "",
      email: fields.email || "",
      password: fields.password || "",
      role: fields.role || "",
      specify: fields.specify || "",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/signup");
    throw error;
  }
  return respond(req, 200, "Account created. An admin must approve it before you can sign in.", "/login");
}
