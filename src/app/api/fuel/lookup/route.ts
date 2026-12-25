import { NextResponse } from "next/server";
import { canSeeFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { lookupFuelContext } from "@/server/fuel-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canSeeFuelRecords(user)) return NextResponse.json({ error: "Fuel Records is not on your account." }, { status: 403 });
  const url = new URL(req.url);
  if (url.searchParams.get("suggest") === "containers") {
    const { suggestFuelContainers } = await import("@/server/fuel-store");
    return NextResponse.json({ containers: await suggestFuelContainers(url.searchParams.get("q") || "") });
  }
  return NextResponse.json(await lookupFuelContext(url.searchParams.get("container") || "", url.searchParams.get("truck") || ""));
}
