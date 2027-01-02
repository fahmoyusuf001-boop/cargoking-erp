import { NextResponse } from "next/server";
import { formatDisplayDate, formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { awaitingPdfSections, daysSinceDo, fieldLoadingTab, fieldPdfTitle, fieldRowMatches, fieldYardMatches, fieldYardTabs, loadingLate } from "@/lib/field-loading";
import { fieldLoadingPdf, type FieldPdfRow } from "@/lib/field-loading-pdf";
import { canSeeFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listFieldLoading, type FieldGatePassView, type FieldQueueRow } from "@/server/field-loading";

const TITLES = { awaiting: "Awaiting D.O. or Entry", pending: "Pending Loading", gateout: "Awaiting Gate Out", delivered: "Delivered" } as const;

function daysWaited(row: FieldQueueRow, tab: "awaiting" | "pending" | "delivered", today: string): number | null {
  if (tab === "awaiting") return row.waitingSince ? daysSinceDo(row.waitingSince, today) : null;
  if (tab === "pending") return row.daysWaiting;
  return null;
}

function placeCell(row: FieldQueueRow): string {
  return row.locationKey === "unassigned" ? "—" : row.location;
}

function portCell(row: FieldQueueRow): string {
  if (!row.portDate) return "—";
  return `${formatDisplayDate(row.portDate)}${row.portEstimated ? " Est." : ""}`;
}

function followUp(row: FieldQueueRow): string {
  const latest = row.followUps[0];
  if (!latest) return "—";
  return `${latest.chasedByName} · ${formatNairobiDateTime(latest.chasedAt)} · ${latest.note}`;
}

function passMatches(pass: FieldGatePassView, q: string, client: string): boolean {
  if (client && !pass.lines.some((line) => line.client === client)) return false;
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [pass.reference, pass.location, pass.notes, pass.preparedByName, ...pass.lines.flatMap((line) => [line.blNumber, line.entryNumber, line.client, line.consignee, line.container, line.destination, line.truck, line.notes])].join(" ").toLowerCase();
  return query.split(/\s+/).filter(Boolean).every((part) => hay.includes(part));
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeFieldLoading(user)) return NextResponse.json({ error: "Field Loading is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const asked = url.searchParams.get("tab");
  const tab = fieldLoadingTab(asked);
  const q = (url.searchParams.get("q") || "").trim();
  const client = (url.searchParams.get("client") || "").trim();
  const missing = url.searchParams.get("missing") === "do" || url.searchParams.get("missing") === "entry" ? url.searchParams.get("missing") : "";
  const yard = (url.searchParams.get("yard") || "").trim();
  const selectedParam = url.searchParams.get("selected");
  const selected = (selectedParam || "").split(",").map((item) => item.trim()).filter(Boolean);
  const today = nairobiToday();
  const board = await listFieldLoading();
  const stamp = formatNairobiDateTime(new Date());

  if (tab === "gateout") {
    const matched = board.gateOut.filter((pass) => passMatches(pass, q, client));
    const yards = fieldYardTabs(matched.map((pass) => ({ locationKey: pass.locationKey, location: pass.location === "FOCUS CFS" ? "FOC" : pass.location })));
    const activeYard = yards.some((item) => item.key === yard) ? yard : "";
    const yardLabel = yards.find((item) => item.key === activeYard)?.label || "";
    const shown = matched.filter((pass) => fieldYardMatches(pass, activeYard));
    const rows = shown.flatMap((pass) => pass.lines.filter((line) => selectedParam == null || selected.includes(line.lineId)).map((line): FieldPdfRow => ({
      cells: [pass.reference, pass.location, line.blNumber, line.entryNumber || "—", line.container || "Loose cargo", line.consignee, line.destination, line.truck || "—", line.driverPhone || "—", line.gatedOut ? "Out" : "Waiting"],
    })));
    const pdf = await fieldLoadingPdf({
      title: fieldPdfTitle(TITLES.gateout, yardLabel),
      printedAt: stamp,
      headers: ["Reference", "Location", "BL", "Entry Number", "Container", "Consignee", "Destination", "Truck", "Driver Number", "Status"],
      weights: [1.5, 0.7, 0.95, 0.9, 1.05, 0.95, 0.8, 0.75, 1.05, 0.65],
      rows,
    });
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Field_Loading", TITLES.gateout, nairobiToday()]), downloadRequested(req.url)),
      },
    });
  }

  const source = tab === "delivered" ? board.delivered : tab === "pending" ? board.pending : board.awaiting;
  const matched = source.filter((row) => fieldRowMatches(row, q, client) && (tab !== "awaiting" || !missing || row.missing === missing));
  const yards = fieldYardTabs(matched);
  const activeYard = yards.some((item) => item.key === yard) ? yard : "";
  const yardLabel = yards.find((item) => item.key === activeYard)?.label || "";
  const shown = matched.filter((row) => fieldYardMatches(row, activeYard) && (tab !== "pending" || selectedParam == null || selected.includes(row.id)));
  const title = fieldPdfTitle(TITLES[tab], yardLabel);
  const pdf = tab === "awaiting"
    ? await fieldLoadingPdf({
      title,
      printedAt: stamp,
      headers: ["BL", "Client", "Consignee", "Location", "Destination", "Containers", "Discharge / Gate in", "Entry no", "Shipping line", "Waiting since", "Days waited", "Last follow-up"],
      weights: [1.05, 0.85, 1.05, 0.8, 0.9, 1.45, 1, 0.85, 0.85, 0.85, 0.6, 1.3],
      sections: awaitingPdfSections(shown.map((row) => ({ row, missing: row.missing, days: daysWaited(row, "awaiting", today) }))).map((section) => ({
        title: section.title,
        tone: section.tone,
        rows: section.rows.map(({ row, days }) => ({
          late: loadingLate(days),
          cells: [row.blNumber, row.client, row.consignee, placeCell(row), row.destination, row.containerText, portCell(row), row.entryNumber || "—", row.shippingLine, formatDisplayDate(row.waitingSince), days == null ? "—" : String(days), followUp(row)],
        })),
      })),
    })
    : await fieldLoadingPdf({
      title,
      printedAt: stamp,
      headers: tab === "pending"
        ? ["BL", "Client", "Consignee", "Location", "Destination", "Containers", "Discharge / Gate in", "Entry Number", "D.O. date", "Days waited"]
        : ["BL", "Client", "Consignee", "Location", "Destination", "Containers", "Discharge / Gate in", "Loading date", "Loaded by", "Trucks", "Driver Number", "Transport company", "Confirmed by"],
      weights: tab === "pending" ? [1.05, 0.85, 1, 0.75, 0.85, 1.4, 0.95, 1.05, 0.85, 0.65] : [0.9, 0.75, 0.95, 0.7, 0.8, 1.2, 0.9, 0.8, 0.85, 0.9, 0.9, 0.85, 0.85],
      rows: shown.map((row): FieldPdfRow => tab === "pending"
        ? { cells: [row.blNumber, row.client, row.consignee, placeCell(row), row.destination, row.containerText, portCell(row), row.entryNumber || "—", formatDisplayDate(row.doDate), row.daysWaiting == null ? "—" : String(row.daysWaiting)] }
        : { cells: [row.blNumber, row.client, row.consignee, placeCell(row), row.destination, row.containerText, portCell(row), formatDisplayDate(row.loadedOn), row.loadedByName || "—", row.trucks || "—", row.truckLines.map((line) => line.driverPhone).filter((phone) => phone && phone !== "—").join(", ") || "—", row.transportCompany || "—", row.confirmedByName || "—"] }),
    });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Field_Loading", TITLES[tab], nairobiToday()]), downloadRequested(req.url)),
    },
  });
}
