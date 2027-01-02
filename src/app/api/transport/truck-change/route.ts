import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { readFields, respond } from "@/lib/http";
import { OfficeError } from "@/server/office-store";
import { changeTripTruck, previewTripTruckChange, requestTripTruckChange } from "@/server/trip-truck-change";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const tripId = new URL(req.url).searchParams.get("tripId") || "";
  try {
    const preview = await previewTripTruckChange(user, tripId);
    return NextResponse.json(preview);
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return respond(req, 401, "Sign in required", "/login");
  const fields = await readFields(req);
  const back = (fields.back || "").startsWith("/transport") ? fields.back : "/transport/unpaid";
  try {
    if (fields.action === "request") {
      await requestTripTruckChange(user, fields);
      return respond(req, 200, "Truck change requested. Admin will review it on Approvals.", back);
    }
    await changeTripTruck(user, fields);
    return respond(req, 200, "Truck changed on the unpaid trip.", back);
  } catch (error) {
    if (error instanceof OfficeError) return respond(req, error.status, error.message, back);
    throw error;
  }
}
