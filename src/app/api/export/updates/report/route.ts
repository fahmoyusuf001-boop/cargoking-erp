import { NextResponse } from "next/server";
import { formatDisplayDate, formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { blWithContainers, daysWaited, matchesUpdatesCargo, storageHoldLabel } from "@/lib/office";
import { can } from "@/lib/permissions";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { updatesReportPdf, type ReportRow } from "@/lib/updates-report-pdf";
import { getCurrentUser } from "@/lib/session";
import { listUpdates } from "@/server/office-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "CLEARING", "edit") && !can(user, "CLEARING", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab") === "gate" ? "gate" : "discharge";
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  const client = (url.searchParams.get("client") || "all").trim();
  const cargoType = (url.searchParams.get("cargoType") || "").trim();
  const { rows, today } = await listUpdates(user, tab);
  const visible = (q ? rows.filter((row) => `${row.blNumber} ${row.consigneeName} ${row.goodsDescription} ${row.vessel} ${row.voyage} ${row.shippingLine}`.toLowerCase().includes(q)) : rows).filter((row) => matchesUpdatesCargo(row.cargoType, cargoType));
  const shown = client.toLowerCase() === "all" ? visible : visible.filter((row) => row.clientLabel.toUpperCase() === client.toUpperCase());
  const stationOrder = ["CNT/PORT CLEARANCE", "MCT", "FOCUS", "AUT", "LPC"];
  const source = [...shown].sort((a, b) => {
    if (tab === "gate") {
      const rank = (label: string) => {
        const index = stationOrder.indexOf(label);
        return index === -1 ? 100 : index;
      };
      const station = rank(a.clearanceLabel) - rank(b.clearanceLabel) || a.clearanceLabel.localeCompare(b.clearanceLabel);
      if (station) return station;
      return (a.dischargeDate || "9999-99-99").localeCompare(b.dischargeDate || "9999-99-99");
    }
    return (a.eta || "9999-99-99").localeCompare(b.eta || "9999-99-99");
  });
  const reportRows: ReportRow[] = source.map((row) => {
    const start = tab === "gate" ? row.dischargeDate : null;
    const days = daysWaited(start, today);
    const storage = storageHoldLabel({ dangerous: row.dangerousCargo, types: row.containers.map((container) => container.kind) });
    return {
      received: formatDisplayDate(row.dateReceived),
      consignee: row.consigneeName,
      client: row.clientLabel || "—",
      bl: blWithContainers(row.blNumber, row.containers),
      goods: row.goodsDescription || "Not set",
      vessel: [row.vessel, row.voyage].filter(Boolean).join(" / ") || "—",
      cargo: row.cargoType === "LOOSE" ? `LOOSE CARGO · ${row.summary}` : row.summary,
      eta: formatDisplayDate(row.eta),
      days: days == null ? "" : String(days),
      status: tab === "gate" ? `${row.dischargedCount} of ${row.containerCount} discharged` : "Awaiting discharge",
      storage: storage || (row.storage ? `${row.storage.daysLeft < 0 ? Math.abs(row.storage.daysLeft) : row.storage.daysLeft}d` : "—"),
      station: row.clearanceLabel,
      heading: tab === "gate" ? `PENDING ENTRY ${row.clearanceLabel} · ${shown.filter((item) => item.clearanceLabel === row.clearanceLabel).length}` : undefined,
      containers: row.containers.map((container) => ({
        number: container.number,
        discharge: formatDisplayDate(container.dischargeDate),
      })),
    };
  });
  const stamp = formatNairobiDateTime(new Date());
  const clientNote = client.toLowerCase() === "all" ? "All clients" : client;
  const title = tab === "gate" ? `DISCHARGED/GATE IN - PENDING ENTRY - ${stamp}` : `AWAITING DISCHARGE - ${stamp}`;
  const pdf = await updatesReportPdf({
    title,
    subtitle: `${clientNote} · ${reportRows.length} file${reportRows.length === 1 ? "" : "s"}${q ? ` · search "${q}"` : ""}`,
    rows: reportRows,
    grouped: tab === "gate",
  });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", pdfFileName([tab === "gate" ? "Discharged_Gate_In" : "Awaiting_Discharge", nairobiToday()]), downloadRequested(req.url)),
    },
  });
}
