import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { isClientUser } from "@/lib/client-portal";
import { listClientRelease } from "@/server/client-portal";
import { OfficeError } from "@/server/office-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  if (!isClientUser(user)) return NextResponse.json({ error: "Client portal only" }, { status: 403 });
  const url = new URL(req.url);
  try {
    const rows = await listClientRelease(user, { q: url.searchParams.get("q") || "", filter: url.searchParams.get("filter") || "all" });
    return NextResponse.json({ rows });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
