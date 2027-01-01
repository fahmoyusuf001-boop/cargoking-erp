import { NextResponse } from "next/server";
import { formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { fieldYardMatches } from "@/lib/field-loading";
import { ownFleetLoadsPdf, ownFleetPdfFileName, selectOwnFleetPdfRows } from "@/lib/own-fleet-pdf";
import { canSeeOwnFleetLoads } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOwnFleetLoads } from "@/server/own-fleet-loads";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeOwnFleetLoads(user)) return NextResponse.json({ error: "Own-fleet allocator access is required" }, { status: 403 });
  const url = new URL(req.url);
  const selected = (url.searchParams.get("selected") || "").split(",").map((item) => item.trim()).filter(Boolean);
  if (!selected.length) return NextResponse.json({ error: "Select at least one container" }, { status: 400 });
  const station = (url.searchParams.get("station") || "").trim();
  const board = await listOwnFleetLoads();
  const visible = board.rows.filter((row) => fieldYardMatches({ locationKey: row.stationKey }, station));
  const rows = selectOwnFleetPdfRows(visible, selected);
  if (!rows.length) return NextResponse.json({ error: "None of the selected containers are on this list" }, { status: 400 });
  const stationLabel = station && station !== "all" ? rows[0]?.stationBadge || station : "All";
  const pdf = await ownFleetLoadsPdf({
    rows,
    printedAt: formatNairobiDateTime(new Date()),
    stationLabel,
  });
  const fileName = ownFleetPdfFileName(nairobiToday(), rows.length);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", fileName, downloadRequested(req.url)),
    },
  });
}
