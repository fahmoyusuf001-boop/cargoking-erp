import { NextResponse } from "next/server";
import { seesDoEntryAlert } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { markDoEntryAlertsSeen } from "@/server/flow-store";

export async function POST() {
  const user = await getCurrentUser();
  if (!user || !seesDoEntryAlert(user)) return NextResponse.json({ error: "Delivery Order is not on your account" }, { status: 403 });
  await markDoEntryAlertsSeen(user.id);
  return NextResponse.json({ ok: true });
}
