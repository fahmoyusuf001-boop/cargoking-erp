import { NextResponse } from "next/server";
import { readFields } from "@/lib/http";
import { canManageFuelRecords } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { saveEpraPrice } from "@/server/fuel-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can update the EPRA pump price." }, { status: 403 });
  try {
    const fields = await readFields(req);
    const saved = await saveEpraPrice(user, { pricePerLitre: fields.pricePerLitre, buyingPricePerLitre: fields.buyingPricePerLitre, confirmSame: fields.confirmSame === "1" || fields.confirmSame === "true" });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the price." }, { status });
  }
}
