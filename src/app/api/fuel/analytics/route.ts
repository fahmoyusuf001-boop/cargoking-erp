import { NextResponse } from "next/server";
import { canManageFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { fuelAnalytics } from "@/server/fuel-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can view fuel consumption analytics." }, { status: 403 });
  const month = new URL(req.url).searchParams.get("month") || "";
  try {
    return NextResponse.json(await fuelAnalytics(user, month));
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load fuel analytics." }, { status });
  }
}
