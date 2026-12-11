import { respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { AppError, uploadSlot } from "@/server/mutations";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return respond(req, 400, "That file is too large to attach. Use a PDF, JPG, PNG or phone photo under 15 MB.", "/delivery");
  }
  const file = form.get("file");
  const blId = String(form.get("blId") || "");
  const slot = String(form.get("slot") || "");
  const back = String(form.get("_back") || `/bls/${blId}`);
  if (!(file instanceof File) || file.size === 0) return respond(req, 400, "Choose a file or photo", back);
  try {
    await uploadSlot(user, blId, slot, file);
  } catch (error) {
    if (error instanceof AppError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Document attached", back);
}
