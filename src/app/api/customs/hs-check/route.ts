import { NextResponse } from "next/server";
import { canUseCustoms } from "@/lib/permissions";
import { hsAlarm } from "@/lib/hs-suggest";
import { getCurrentUser } from "@/lib/session";
import { loadHsIndex } from "@/server/hs-suggest";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseCustoms(user)) return NextResponse.json({ error: "Customs Desk is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const duty = url.searchParams.get("duty");
  const { index } = await loadHsIndex();
  const alarm = hsAlarm(index, {
    description: url.searchParams.get("desc") || "",
    hs: url.searchParams.get("hs") || "",
    duty: duty == null || duty === "" ? null : Number(duty),
  });
  return NextResponse.json({
    text: alarm?.text || "",
    hs: alarm?.suggested || "",
    duty: alarm?.duty ?? null,
    count: alarm?.count || 0,
  });
}
