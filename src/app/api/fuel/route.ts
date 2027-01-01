import { NextResponse } from "next/server";
import { readFields } from "@/lib/http";
import { canSeeFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { confirmPendingFuel, createFuelRecord, deleteFuelRecord, fuelDeskData, updateFuelRecord } from "@/server/fuel-store";
import { guardFormPost } from "@/server/form-submit-guard";

function fail(error: unknown) {
  const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
  const message = error instanceof Error ? error.message : "Could not save the fuel record.";
  return NextResponse.json({ error: message }, { status });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !canSeeFuelRecords(user)) return NextResponse.json({ error: "Fuel Records is not on your account." }, { status: 403 });
  return NextResponse.json(await fuelDeskData(user));
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canSeeFuelRecords(user)) return NextResponse.json({ error: "Fuel Records is not on your account." }, { status: 403 });
  try {
    const fields = await readFields(req);
    if (fields.intent === "delete") {
      await deleteFuelRecord(user, fields.id || "");
      return NextResponse.json({ ok: true });
    }
    if (fields.intent === "confirm") return NextResponse.json({ record: await confirmPendingFuel(user, fields.id || "", fields) });
    if (fields.id) return NextResponse.json({ record: await updateFuelRecord(user, fields.id, fields) });
    return NextResponse.json({ record: await createFuelRecord(user, fields) });
  } catch (error) {
    return fail(error);
  }
}
