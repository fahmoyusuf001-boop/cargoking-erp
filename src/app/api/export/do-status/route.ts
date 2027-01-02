import { NextResponse } from "next/server";
import { formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import {
  doStatusContainerCount,
  doStatusFilterSummary,
  doStatusPdfFileName,
  doStatusSourceRows,
  doStatusViewNote,
  doStatusViewTitle,
  filterDoStatusRows,
  parseDoStatusFilters,
  toDoStatusPdfRow,
} from "@/lib/do-status-report";
import { doStatusPdf } from "@/lib/do-status-pdf";
import { contentDisposition, downloadRequested } from "@/lib/file-download";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listDelivery } from "@/server/flow-store";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!can(user, "DELIVERY", "view")) return NextResponse.json({ error: "You do not have access to this module" }, { status: 403 });
  const url = new URL(req.url);
  const filters = parseDoStatusFilters({
    q: url.searchParams.get("q"),
    client: url.searchParams.get("client"),
    line: url.searchParams.get("line"),
    delayed5d: url.searchParams.get("delayed5d"),
    view: url.searchParams.get("view"),
  });
  const [status, open] = await Promise.all([
    listDelivery(user, "status"),
    filters.view === "entry-registered" ? listDelivery(user, "open") : Promise.resolve({ today: "", rows: [] }),
  ]);
  const today = status.today || nairobiToday();
  const source = doStatusSourceRows(filters.view, status.rows, open.rows);
  const shown = filterDoStatusRows(source, filters, today);
  const pdf = await doStatusPdf({
    title: doStatusViewTitle(filters.view),
    note: doStatusViewNote(filters.view),
    filters: doStatusFilterSummary(filters),
    generatedAt: formatNairobiDateTime(new Date()),
    generatedBy: user.name,
    files: shown.length,
    containers: doStatusContainerCount(shown),
    rows: shown.map((row) => toDoStatusPdfRow(row, today)),
  });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition("application/pdf", doStatusPdfFileName(filters.view, nairobiToday()), downloadRequested(req.url)),
    },
  });
}
