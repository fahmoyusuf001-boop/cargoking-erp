import { proposalFromFields } from "@/lib/charge-correction";
import { relativeLocation, readFields, respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { requestOrApplyCorrection } from "@/server/charge-correction";
import { guardFormPost } from "@/server/form-submit-guard";

function safeBack(value: string | undefined, fallback: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  try {
    return relativeLocation(value);
  } catch {
    return fallback;
  }
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const fields = await readFields(req);
  const back = safeBack(fields.back, "/accounting/corrections");
  if (!user) return respond(req, 401, "Sign in required", "/login");
  try {
    await requestOrApplyCorrection(user, {
      paymentId: fields.paymentId || "",
      action: fields.correctionAction || "",
      reason: fields.reason || "",
      proposal: proposalFromFields(fields),
      applyNow: fields.mode === "apply",
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  const applied = fields.mode === "apply";
  return respond(req, 200, applied ? "Correction applied." : "Correction requested. It waits for Admin.", applied ? back : "/accounting/corrections");
}
