import { NextResponse } from "next/server";
import { readFields, respond } from "@/lib/http";
import { canManageFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { addFuelCompany } from "@/server/fuel-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return respond(req, 403, "Only Admin can manage truck companies.", "/transport");
  try {
    const fields = await readFields(req);
    await addFuelCompany(user, fields.name || "", fields.confirmSimilar === "1");
    return respond(req, 200, "Truck company added", "/transport");
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    const message = error instanceof Error ? error.message : "Could not save the company.";
    if ((req.headers.get("accept") || "").includes("application/json")) return NextResponse.json({ error: message }, { status });
    return respond(req, status, message, "/transport");
  }
}
