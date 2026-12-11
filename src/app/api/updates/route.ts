import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError, saveUpdateFile, type FileInput } from "@/server/office-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "CLEARING", "edit")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const body = (await req.json()) as FileInput & { id?: string };
  try {
    const saved = await saveUpdateFile(body, body.id, user.id);
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
