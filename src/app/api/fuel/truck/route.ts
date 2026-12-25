import { NextResponse } from "next/server";
import { readFields } from "@/lib/http";
import { canRegisterFuelTruck } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { saveRegisteredTruck } from "@/server/fuel-store";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canRegisterFuelTruck(user)) return NextResponse.json({ error: "Only Admin or Transport office staff can register a truck." }, { status: 403 });
  try {
    const fields = await readFields(req);
    const truck = await saveRegisteredTruck(user, {
      id: fields.id || undefined,
      truckNumber: fields.truckNumber,
      truckOwner: fields.truckOwner,
      truckCompany: fields.truckCompany,
      active: fields.active !== "0" && fields.active !== "false",
    });
    return NextResponse.json({ ok: true, truck });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the truck." }, { status });
  }
}
