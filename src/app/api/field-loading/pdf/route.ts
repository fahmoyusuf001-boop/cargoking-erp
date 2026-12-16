import { NextResponse } from "next/server";
import { formatDisplayDate, formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { contentDisposition, downloadRequested, pdfFileName } from "@/lib/file-download";
import { awaitingPdfSections, daysSinceDo, fieldRowMatches, loadingLate } from "@/lib/field-loading";
import { fieldLoadingPdf, type FieldPdfRow } from "@/lib/field-loading-pdf";
import { canSeeFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listFieldLoading, type FieldQueueRow } from "@/server/field-loading";

const TITLES = { awaiting: "Awaiting D.O. or Entry", pending: "Pending Loading", delivered: "Delivered" } as const;

function daysWaited(row: FieldQueueRow, tab: "awaiting" | "pending" | "delivered", today: string): number | null {
  if (tab === "awaiting") return row.waitingSince ? daysSinceDo(row.waitingSince, today) : null;
  if (tab === "pending") return row.daysWaiting;
  return null;
}

function followUp(row: FieldQueueRow): string {
  const latest = row.followUps[0];
  if (!latest) return "—";
  return `${latest.chasedByName} · ${formatNairobiDateTime(latest.chasedAt)} · ${latest.note}`;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canSeeFieldLoading(user)) return NextResponse.json({ error: "Field Loading is not on your account" }, { status: 403 });
  const url = new URL(req.url);
  const asked = url.searchParams.get("tab");
  const tab = asked === "pending" || asked === "delivered" ? asked : "awaiting";
  const q = (url.searchParams.get("q") || "").trim();
  const client = (url.searchParams.get("client") || "").trim();
  const missing = url.searchParams.get("missing") === "do" || url.searchParams.get("missing") === "entry" ? url.searchParams.get("missing") : "";
  const today = nairobiToday();
  const board = await listFieldLoading();
  const source = tab === "delivered" ? board.delivered : tab === "pending" ? board.pending : board.awaiting;
  const shown = source.filter((row) => fieldRowMatches(row, q, client) && (tab !== "awaiting" || !missing || row.missing === missing));
  const stamp = formatNairobiDateTime(new Date());
  const pdf = tab === "awaiting"
    ? await fieldLoadingPdf({
      title: TITLES.awaiting,
      printedAt: stamp,
      headers: ["BL", "Client", "Consignee", "Containers", "Entry no", "Shipping line", "Waiting since", "Days waited", "Last follow-up"],
      weights: [1.25, 1.05, 1.35, 2.1, 1.05, 1.05, 1, 0.75, 1.7],
      sections: awaitingPdfSections(shown.map((row) => ({ row, missing: row.missing, days: daysWaited(row, "awaiting", today) }))).map((section) => ({
        title: section.title,
        tone: section.tone,
        rows: section.rows.map(({ row, days }) => ({
          late: loadingLate(days),
          cells: [row.blNumber, row.client, row.consignee, row.containerText, row.entryNumber || "—", row.shippingLine, formatDisplayDate(row.waitingSince), days == null ? "—" : String(days), followUp(row)],
        })),
      })),
    })
    : await fieldLoadingPdf({
      title: TITLES[tab],
      printedAt: stamp,
      headers: tab === "pending"
        ? ["BL", "Client", "Consignee", "Containers", "Entry no", "D.O. date", "Days waited"]
        : ["BL", "Client", "Consignee", "Containers", "Loading date", "Loaded by", "Trucks", "Transport company", "Confirmed by"],
      weights: tab === "pending" ? [1.3, 1.15, 1.45, 2.2, 1.15, 1.05, 0.8] : [1.2, 1, 1.25, 1.8, 1, 1.1, 1.3, 1.2, 1.1],
      rows: shown.map((row): FieldPdfRow => tab === "pending"
        ? { cells: [row.blNumber, row.client, row.consignee, row.containerText, row.entryNumber || "—", formatDisplayDate(row.doDate), row.daysWaiting == null ? "—" : String(row.daysWaiting)] }
        : { cells: [row.blNumber, row.client, row.consignee, row.containerText, formatDisplayDate(row.loadedOn), row.loadedByName || "—", row.trucks || "—", row.transportCompany || "—", row.confirmedByName || "—"] }),
    });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", pdfFileName(["Field_Loading", TITLES[tab], nairobiToday()]), downloadRequested(req.url)),
    },
  });
}
