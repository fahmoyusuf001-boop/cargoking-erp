import { uploadMime } from "@/lib/slots";
import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { payTrips } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  const form = await req.formData();
  const back = String(form.get("back") || "/transport/month");
  const safe = back.startsWith("/transport") ? back : "/transport/month";
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const file = form.get("proof");
  let upload: { bytes: Buffer; mimeType: string; fileName: string } | null = null;
  if (file instanceof File && file.size > 0) {
    const mime = uploadMime(file.type, file.name);
    if (!mime) return respond(req, 400, "Upload a PDF, JPG, PNG or a phone photo", safe);
    upload = { bytes: Buffer.from(await file.arrayBuffer()), mimeType: mime, fileName: file.name || "proof" };
  }
  try {
    await payTrips(user, String(form.get("tripIds") || "").split(","), {
      paidOn: String(form.get("paidOn") || ""),
      mode: String(form.get("mode") || ""),
      amount: String(form.get("amount") || ""),
      chequeNumber: String(form.get("chequeNumber") || ""),
      confirmation: String(form.get("confirmation") || ""),
      upload,
    });
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, safe);
    throw error;
  }
  return respond(req, 200, "Payment recorded. The trip is now on Paid trips.", safe);
}
