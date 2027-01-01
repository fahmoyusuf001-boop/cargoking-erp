import { readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { decideChargeCorrection } from "@/server/charge-correction";
import { OfficeError } from "@/server/office-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const decision = fields.decision === "REJECT" ? "REJECT" : "APPROVE";
  try {
    await decideChargeCorrection(user, fields.requestId || "", decision, fields.note || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, "/accounting/corrections");
    throw error;
  }
  return respond(req, 200, decision === "APPROVE" ? "Correction approved." : "Correction rejected. The charge was left as it is.", "/accounting/corrections");
}
