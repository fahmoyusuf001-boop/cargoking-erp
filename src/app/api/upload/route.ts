import { respond } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { AppError, uploadSlot } from "@/server/mutations";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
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
    const saved = await uploadSlot(user, blId, slot, file);
    console.info(`upload stored slot=${slot} id=${saved.id} bytes=${saved.sizeBytes}`);
    return respond(req, 200, "Document attached", back, { id: saved.id, fileName: saved.fileName });
  } catch (error) {
    if (error instanceof AppError) {
      console.info(`upload rejected slot=${slot} status=${error.status}`);
      return respond(req, error.status, error.message, back);
    }
    throw error;
  }
}
