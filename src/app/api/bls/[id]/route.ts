import { NextResponse } from "next/server";
import { writeAudit } from "@/lib/audit";
import { projectBl } from "@/lib/bl-view";
import { can, canSeeBl, fieldRestricted } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { loadRecord } from "@/server/queries";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeBl(user)) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const { id } = await ctx.params;
  const loaded = await loadRecord(user, id);
  if (!loaded) return NextResponse.json({ error: "BL not found" }, { status: 404 });
  if (fieldRestricted(user) && loaded.full.allocatedToId !== user.id) {
    return NextResponse.json({ error: "You do not have access to this file" }, { status: 403 });
  }
  const view = projectBl(loaded.full, user);
  if (can(user, "ACCOUNTS", "view")) {
    await writeAudit({
      userId: user.id,
      action: "VIEW",
      entity: "BillOfLading",
      entityId: loaded.full.id,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: `Viewed money on ${loaded.full.blNumber}`,
    });
  }
  return NextResponse.json(view);
}
