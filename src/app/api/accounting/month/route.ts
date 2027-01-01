import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { closeMonth } from "@/server/flow-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  try {
    await closeMonth(user, fields.monthKey || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/accounting?tab=statements");
    throw error;
  }
  return respond(req, 200, "Month closed", `/accounting?tab=statements&month=${fields.monthKey}`);
}
