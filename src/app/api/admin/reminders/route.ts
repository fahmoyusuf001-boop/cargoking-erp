import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { runReminders } from "@/server/reminders";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  if (!isAdmin(user)) return respond(req, 403, "Only an admin can run reminders", "/");
  const result = await runReminders();
  return respond(req, 200, `Reminders checked. Sent ${result.sent}.`, "/");
}
