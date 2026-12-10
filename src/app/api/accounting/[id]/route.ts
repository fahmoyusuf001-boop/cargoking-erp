import { NextResponse } from "next/server";
import { denyUnless } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { OfficeError, saveAccounting } from "@/server/office-store";
import { writeAudit } from "@/lib/audit";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const denied = denyUnless(user, "ACCOUNTS", "edit");
  if (denied) return NextResponse.json(denied.body, { status: denied.status });
  const { id } = await ctx.params;
  try {
    const result = await saveAccounting(id, await req.json());
    await writeAudit({
      userId: user!.id,
      action: "UPDATE",
      entity: "AccountingSheet",
      entityId: id,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: `Saved accounting. Total KSH ${result.totalKsh}`,
    });
    return NextResponse.json({ ok: true, totalKsh: result.totalKsh });
  } catch (error) {
    if (error instanceof OfficeError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
