import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { decideSpareDelete } from "@/server/spares-delete";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const back = "/admin/approvals";
  try {
    const result = await decideSpareDelete(user, fields);
    return respond(req, 200, result.status === "APPROVED" ? "Spares delete approved. The record is hidden and stock was reversed where needed." : "Spares delete rejected.", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
