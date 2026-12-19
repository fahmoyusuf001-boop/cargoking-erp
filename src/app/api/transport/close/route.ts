import { relativeLocation } from "@/lib/http";
import { getCurrentUser } from "@/lib/session";
import { NextResponse } from "next/server";
import { OfficeError } from "@/server/office-store";
import { closeTrip } from "@/server/transport-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const form = await req.formData();
  const back = String(form.get("back") || "/transport/month");
  try {
    await closeTrip(user, String(form.get("tripId") || ""));
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
  return new NextResponse(null, { status: 303, headers: { Location: relativeLocation(back.startsWith("/transport") ? back : "/transport/month", { key: "ok", value: "Trip closed" }) } });
}
