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
  if (url.searchParams.get("suggest") === "loose-bls") {
    const { suggestLooseBls } = await import("@/server/fuel-store");
    return NextResponse.json({ bls: await suggestLooseBls(url.searchParams.get("q") || "") });
  }
  if (url.searchParams.get("cargo") === "loose") {
    const { lookupLooseFuel } = await import("@/server/fuel-store");
    return NextResponse.json(await lookupLooseFuel({
      blNumber: url.searchParams.get("bl") || "",
      truckNumber: url.searchParams.get("truck") || "",
      fuelingDate: url.searchParams.get("date") || "",
    }));
  }
  return NextResponse.json(await lookupFuelContext(url.searchParams.get("container") || "", url.searchParams.get("truck") || ""));
}
