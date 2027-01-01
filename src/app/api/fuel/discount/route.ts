import { NextResponse } from "next/server";
import { readFields } from "@/lib/http";
import { canManageFuelRecords, canSeeFuelProfit } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { approveCompanyDiscount, fuelDeskData, latestEpraPrice } from "@/server/fuel-store";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can manage company fuel discounts." }, { status: 403 });
  const data = await fuelDeskData(user);
  const price = await latestEpraPrice();
  return NextResponse.json({
    discounts: data.discounts,
    discountReviewNeeded: data.discountReviewNeeded,
    ...(canSeeFuelProfit(user) ? { buyingPricePerLitre: price?.buyingPricePerLitre ?? null } : {}),
  });
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user || !canManageFuelRecords(user)) return NextResponse.json({ error: "Only Admin can approve company fuel discounts." }, { status: 403 });
  try {
    const fields = await readFields(req);
    const discount = await approveCompanyDiscount(user, fields);
    return NextResponse.json({ ok: true, discount });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) || 400 : 400;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not approve the discount." }, { status });
  }
}
