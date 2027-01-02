import { NextResponse } from "next/server";
import { canApproveSpares, canReceiveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareRepeatCheck } from "@/server/spares";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canReceiveSpares(user) && !canApproveSpares(user)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const url = new URL(req.url);
  try {
    const result = await spareRepeatCheck(user, url.searchParams.get("plate") || "", url.searchParams.get("partId") || "", url.searchParams.get("truckId") || "");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not check the repeat";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
