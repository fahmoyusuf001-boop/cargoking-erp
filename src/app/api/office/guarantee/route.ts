import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { OfficeError } from "@/server/office-store";
import { saveGuaranteeDetails } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  const blId = String(form.get("blId") || "");
  const back = String(form.get("back") || `/updates/${blId}`);
  try {
    await saveGuaranteeDetails(user, blId, {
      number: String(form.get("guaranteeNumber") || ""),
      depot: String(form.get("guaranteeDepot") || ""),
      expiry: String(form.get("guaranteeExpiry") || ""),
    });
  } catch (error) {
    if (error instanceof OfficeError) return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(back.startsWith("/") ? back : "/updates", { key: "error", value: error.message }) } });
    throw error;
  }
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(back.startsWith("/") ? back : "/updates", { key: "ok", value: "Guarantee saved" }) } });
}
