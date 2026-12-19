import { NextResponse } from "next/server";
import { writeAudit } from "@/lib/audit";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { accountsSummary } from "@/server/queries";

export async function GET() {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "view");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const data = await accountsSummary();
  await writeAudit({
    userId: user!.id,
    action: "VIEW",
    entity: "AccountsSummary",
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: "Viewed accounts summary",
  });
  return NextResponse.json(data);
}
