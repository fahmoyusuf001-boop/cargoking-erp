import { NextResponse } from "next/server";
import { canManageFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { fuelDailyReport } from "@/server/fuel-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can view daily fuel totals." }, { status: 403 });
  const params = new URL(req.url).searchParams;
  try {
    return NextResponse.json(await fuelDailyReport(user, params.get("from") || "", params.get("to") || ""));
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load daily fuel totals." }, { status });
  }
}
