import { NextResponse } from "next/server";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { searchSpareParts } from "@/server/spares-catalog";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeSpares(user)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const url = new URL(req.url);
  try {
    const result = await searchSpareParts(user, url.searchParams.get("q") || "");
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not search parts";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
