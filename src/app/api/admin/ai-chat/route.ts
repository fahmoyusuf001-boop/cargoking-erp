import { NextResponse } from "next/server";
import { parseDailyLimit } from "@/lib/ai-chat";
import { relativeLocation } from "@/lib/http";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { saveDailyLimit } from "@/server/ai-chat";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Only an admin can change this" }, { status: 403 });
  const form = await req.formData();
  const limit = parseDailyLimit(String(form.get("dailyLimit") || ""));
  if (limit == null) {
    return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin", { key: "error", value: "Enter a daily limit from 1 to 500." }) } });
  }
  await saveDailyLimit(limit);
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation("/admin", { key: "ok", value: `AI Assistant daily limit set to ${limit} messages.` }) } });
}
