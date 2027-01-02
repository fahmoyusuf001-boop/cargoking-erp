import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { readFields, relativeLocation } from "@/lib/http";
import { rulesFromFields } from "@/lib/do-performance";
import { saveDoPerformanceRules } from "@/server/do-performance";
import { NextResponse } from "next/server";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Only an admin can change this" }, { status: 403 });
  const fields = await readFields(req);
  const parsed = rulesFromFields(fields);
  const back = new URLSearchParams({ tab: "performance" });
  if (/^\d{4}-\d{2}-\d{2}$/.test(fields.from || "")) back.set("from", fields.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fields.to || "")) back.set("to", fields.to);
  if (fields.client && fields.client.toLowerCase() !== "all") back.set("client", fields.client);
  if ("error" in parsed) {
    return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(`/delivery?${back.toString()}`, { key: "error", value: parsed.error }) } });
  }
  await saveDoPerformanceRules(user.id, parsed.rules);
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(`/delivery?${back.toString()}`, { key: "ok", value: "Targets and owners saved" }) } });
}
