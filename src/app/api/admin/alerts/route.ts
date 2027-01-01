import { relativeLocation } from "@/lib/http";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { saveDetentionAlertEmail } from "@/server/detention-mail";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Only an admin can change this" }, { status: 403 });
  const form = await req.formData();
  try {
    await saveDetentionAlertEmail(String(form.get("email") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save";
    return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/alerts", { key: "error", value: message }) } });
  }
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin/alerts", { key: "ok", value: "Saved" }) } });
}
