import { NextResponse } from "next/server";
import { readFields } from "@/lib/http";
import { canManageFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { addFuelCompany } from "@/server/fuel-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can manage truck companies." }, { status: 403 });
  try {
    const fields = await readFields(req);
    const name = await addFuelCompany(user, fields.name || "");
    return NextResponse.json({ ok: true, name });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the company." }, { status });
  }
}
