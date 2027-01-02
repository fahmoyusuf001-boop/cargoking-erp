import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { OfficeError } from "@/server/office-store";
import { archiveSmsRecipient, saveSmsRecipient } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  try {
    if (String(form.get("action")) === "archive") {
      const result = await archiveSmsRecipient(user, String(form.get("id") || ""), String(form.get("reason") || ""));
      return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/sms", { key: "ok", value: result === "requested" ? "Delete requested. A Super Admin has to approve it." : "Recipient removed" }) } });
    }
    else await saveSmsRecipient(user, String(form.get("name") || ""), String(form.get("phone") || ""));
  } catch (error) {
    if (error instanceof OfficeError) return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/sms", { key: "error", value: error.message }) } });
    throw error;
  }
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/sms", { key: "ok", value: "Saved" }) } });
}
