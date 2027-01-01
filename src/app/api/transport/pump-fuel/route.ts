import { NextResponse } from "next/server";
import { readFields, respond } from "@/lib/http";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError } from "@/server/office-store";
import { pumpFuelBanner } from "@/lib/fuel-records";
import { pumpFuelForContainer, pumpFuelForLoose } from "@/server/fuel-store";
import { applyPumpFuel } from "@/server/transport-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "TRANSPORT", "view")) return NextResponse.json({ error: "Transport is not on your account." }, { status: 403 });
  const url = new URL(req.url);
  const loose = url.searchParams.get("cargo") === "loose";
  const summary = loose
    ? await pumpFuelForLoose(url.searchParams.get("truck") || "", url.searchParams.get("bl") || "")
    : await pumpFuelForContainer(url.searchParams.get("container") || "");
  return NextResponse.json({ summary, banner: summary ? pumpFuelBanner(summary, loose ? "this truck and Loose Cargo BL" : "this container") : "" });
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const back = (fields.back || "").startsWith("/transport") ? fields.back : "/transport/month";
  try {
    await applyPumpFuel(user, fields.tripId || "");
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
  return respond(req, 200, "Pump fuel applied to this trip.", back);
}
