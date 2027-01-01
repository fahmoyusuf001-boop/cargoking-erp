import { getCurrentUser } from "@/lib/session";
import { respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { fitTyre, registerTyreUnits, removeTyre, saveTyreCheck } from "@/server/tyre-desk";
import { guardFormPost } from "@/server/form-submit-guard";

function back(form: FormData, fallback: string) {
  const next = String(form.get("back") || "").trim();
  return next.startsWith("/tyres") ? next : fallback;
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const form = await req.formData();
  const action = String(form.get("action") || "");
  const dest = back(form, "/tyres");
  try {
    if (action === "register") {
      await registerTyreUnits({
        serials: String(form.get("serial") || "").split(/[\n,]+/),
        brand: String(form.get("brand") || ""),
        size: String(form.get("size") || ""),
        kind: String(form.get("kind") || "NEW").toUpperCase(),
        supplier: String(form.get("supplier") || ""),
        costKes: Number(String(form.get("costKes") || "0")),
      });
      return respond(req, 200, "Tyre registered in store", dest);
    }
    if (action === "fit") {
      await fitTyre(user, form);
      return respond(req, 200, "Tyre fitted", dest);
    }
    if (action === "remove") {
      await removeTyre(user, form);
      return respond(req, 200, "Tyre removed", dest);
    }
    if (action === "check") {
      const saved = await saveTyreCheck(user, form);
      return respond(req, 200, saved.mismatch ? "Tyre check saved. Admin alert raised." : "Tyre check saved", dest);
    }
    return respond(req, 400, "Unknown tyres action", dest);
  } catch (error) {
    const message = error instanceof OfficeError ? error.message : "Could not save the tyre";
    const status = error instanceof OfficeError ? error.status : 400;
    return respond(req, status, message, dest);
  }
}
