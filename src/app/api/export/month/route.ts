import { NextResponse } from "next/server";
import { monthWorkbook } from "@/lib/exporters";
import { formatContainerQty } from "@/lib/money";
import { canSeeBl, can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { monthBundle } from "@/server/queries";
import { nairobiToday } from "@/lib/dates";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeBl(user)) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const month = new URL(req.url).searchParams.get("m") || nairobiToday().slice(0, 7);
  const { rows } = await monthBundle(user, month);
  const accounts = can(user, "ACCOUNTS", "view");
  const data = rows.map(({ full, summary }) => {
    const base: Record<string, string | number | null> = {
      BL: full.blNumber,
      Client: full.clientName,
      Consignee: full.consigneeName,
      Cargo: full.cargoType,
      Containers: formatContainerQty(full.cargoType, full.containers.map((container) => container.size)),
      Stage: full.stageLabel,
      ETA: full.eta,
      Urgency: summary.urgency.colour,
      "Missing items": summary.missingCount,
    };
    if (accounts && summary.profit) {
      base.Billed = summary.profit.billed;
      base.Spent = summary.profit.spent;
      base.Profit = summary.profit.profit;
    }
    return base;
  });
  const buffer = await monthWorkbook(data);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="cargoking-${month}.xlsx"`,
    },
  });
}
