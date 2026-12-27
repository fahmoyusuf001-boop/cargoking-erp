import { formatDisplayDate, formatNairobiDateTime } from "@/lib/dates";
import { fieldConsigneeName } from "@/lib/field-loading";
import {
  daysWaited,
  delayedOverFiveDays,
  depositPending,
  doCurrentStatus,
  doShippingLineName,
  entryRegisteredAwaitingDo,
  lodgedOverTwoDays,
  matchesDoSearch,
  matchesDoShippingLine,
  paidNotLodged,
} from "@/lib/office";

export const DO_STATUS_VIEWS = ["all", "not-lodged", "lodged-2d", "entry-registered"] as const;
export type DoStatusView = (typeof DO_STATUS_VIEWS)[number];

export type DoStatusFilters = {
  q: string;
  client: string;
  line: string;
  delayed5d: boolean;
  view: DoStatusView;
};

export type DoStatusListRow = {
  id: string;
  blNumber: string;
  containerBadge?: string | null;
  consigneeName?: string | null;
  destination?: string | null;
  clientLabel: string;
  clearanceLabel?: string | null;
  cargoType?: string | null;
  gateInDate?: string | null;
  gateEstimated?: boolean | null;
  dischargeDate?: string | null;
  dischargeEstimated?: boolean | null;
  shippingLine?: string | null;
  shippingDerived?: string | null;
  doPaid?: boolean | null;
  doPaidAt?: string | null;
  entryNumber?: string | null;
  entryRegisteredAt?: Date | string | null;
  storage?: { daysLeft: number; tone?: string | null } | null;
  hold?: string | null;
  tag?: string | null;
  openTop?: boolean | null;
  reefer?: boolean | null;
  summary?: string | null;
  containers?: { number: string }[] | null;
  lodged?: boolean | null;
  lodgedAt?: Date | string | null;
  issued?: boolean | null;
  telexConfirmed?: boolean | null;
  depositNeeded?: boolean | null;
  hasDepositProof?: boolean | null;
  amount?: number | null;
  currency?: string | null;
};

export type DoStatusPdfRow = {
  gateIn: string;
  storage: string;
  storageOverdue: boolean;
  consignee: string;
  destination: string;
  station: string;
  bl: string;
  status: string;
  statusMissing: boolean;
  entry: string;
  cargo: string;
  shipping: string;
  days: string;
};

export function parseDoStatusView(value?: string | null): DoStatusView {
  return value === "not-lodged" || value === "lodged-2d" || value === "entry-registered" ? value : "all";
}

export function parseDoStatusFilters(query: {
  q?: string | null;
  client?: string | null;
  line?: string | null;
  delayed5d?: string | null;
  view?: string | null;
}): DoStatusFilters {
  return {
    q: (query.q || "").trim(),
    client: (query.client || "all").trim() || "all",
    line: (query.line || "all").trim() || "all",
    delayed5d: query.delayed5d === "1",
    view: parseDoStatusView(query.view),
  };
}

export function doStatusViewTitle(view: DoStatusView): string {
  if (view === "not-lodged") return "Paid & Not Lodged";
  if (view === "lodged-2d") return "Lodged > 2 days";
  if (view === "entry-registered") return "Entry Registered - D.O Not Issued";
  return "D.O Status";
}

export function doStatusViewNote(view: DoStatusView): string {
  if (view === "not-lodged") return "Paid delivery orders that have not been lodged.";
  if (view === "lodged-2d") return "Lodged delivery orders still waiting more than 2 days.";
  if (view === "entry-registered") return "Shipments whose entry is registered and whose D.O has not been issued, for whatever reason.";
  return "Paid files still waiting for the delivery order to be issued.";
}

export function matchesDoStatusView(row: DoStatusListRow, view: DoStatusView, now = new Date()): boolean {
  if (view === "not-lodged") return paidNotLodged({ doPaid: Boolean(row.doPaid), lodged: Boolean(row.lodged) });
  if (view === "lodged-2d") return lodgedOverTwoDays({ lodged: Boolean(row.lodged), issued: Boolean(row.issued), lodgedAt: row.lodgedAt }, now);
  if (view === "entry-registered") return entryRegisteredAwaitingDo(row);
  return true;
}

export function doStatusSourceRows(view: DoStatusView, statusRows: DoStatusListRow[], openRows: DoStatusListRow[]): DoStatusListRow[] {
  return view === "entry-registered" ? openRows.filter((row) => entryRegisteredAwaitingDo(row)) : statusRows;
}

/** Same search, shipping line, delayed, view and client filters as the D.O Status screen. */
export function filterDoStatusRows(rows: DoStatusListRow[], filters: DoStatusFilters, today: string, now = new Date()): DoStatusListRow[] {
  const visible = filters.q ? rows.filter((row) => matchesDoSearch(filters.q, { ...row, consigneeName: row.consigneeName || undefined, destination: row.destination || undefined, containers: row.containers || undefined })) : rows;
  const scoped = visible.filter((row) => matchesDoShippingLine(row, filters.line) && (!filters.delayed5d || delayedOverFiveDays(row.dischargeDate, today)));
  const viewed = scoped.filter((row) => matchesDoStatusView(row, filters.view, now));
  if (filters.client.toLowerCase() === "all") return viewed;
  return viewed.filter((row) => row.clientLabel.toUpperCase() === filters.client.toUpperCase());
}

export function doStatusFilterSummary(filters: DoStatusFilters): string {
  const parts = [
    `View: ${doStatusViewTitle(filters.view)}`,
    filters.client.toLowerCase() === "all" ? "Client: All my clients" : `Client: ${filters.client}`,
    filters.line.toLowerCase() === "all" ? "Shipping line: All shipping lines" : `Shipping line: ${filters.line}`,
    filters.q ? `Search: ${filters.q}` : "Search: none",
    filters.delayed5d ? "Delayed > 5 days: Yes" : "Delayed > 5 days: No",
  ];
  return parts.join("  ·  ");
}

export function doStatusPdfHref(filters: DoStatusFilters): string {
  const params = new URLSearchParams();
  if (filters.view !== "all") params.set("view", filters.view);
  if (filters.q) params.set("q", filters.q);
  if (filters.client.toLowerCase() !== "all") params.set("client", filters.client);
  if (filters.line.toLowerCase() !== "all") params.set("line", filters.line);
  if (filters.delayed5d) params.set("delayed5d", "1");
  const query = params.toString();
  return query ? `/api/export/do-status?${query}` : "/api/export/do-status";
}

export function doStatusPdfFileName(view: DoStatusView, day: string): string {
  const title = view === "entry-registered" ? "Entry_Registered_DO_Not_Issued" : doStatusViewTitle(view).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `DO_Status_${title}_${day}.pdf`;
}

export function doStatusContainerCount(rows: { containers?: { number: string }[] | null }[]): number {
  return rows.reduce((sum, row) => sum + (row.containers?.length || 0), 0);
}

function storageText(row: DoStatusListRow): { text: string; overdue: boolean } {
  if (row.hold) return { text: row.hold, overdue: false };
  if (!row.storage) return { text: "—", overdue: false };
  const overdue = row.storage.daysLeft < 0;
  const text = overdue ? `${Math.abs(row.storage.daysLeft)} overdue` : `${row.storage.daysLeft}d left`;
  return { text: row.gateEstimated ? `${text} Est.` : text, overdue };
}

function cargoText(row: DoStatusListRow): string {
  const kind = row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED";
  const extras = [row.tag, row.openTop ? "OPEN TOP" : "", row.reefer ? "REEFER" : ""].filter(Boolean);
  return [`${kind} · ${row.summary || "—"}`, ...extras].join(" · ");
}

function shippingText(row: DoStatusListRow): string {
  const line = doShippingLineName(row) || "—";
  const derived = !row.shippingLine && row.shippingDerived ? " (from BL)" : "";
  const amount = row.amount ? ` · ${row.currency || "KSH"} ${row.amount.toLocaleString("en-KE")}` : "";
  return `${line}${derived}${amount}`;
}

function daysText(row: DoStatusListRow, today: string): string {
  if (!row.dischargeDate) return "—";
  const end = row.doPaid && row.doPaidAt ? row.doPaidAt : today;
  const days = daysWaited(row.dischargeDate, end);
  if (days == null) return "—";
  const paid = row.doPaid ? " to D.O paid" : "";
  const estimated = row.dischargeEstimated ? " Est." : "";
  return `${days}${paid}${estimated}`;
}

function entryText(row: DoStatusListRow): string {
  if (!row.entryNumber) return "—";
  if (!row.entryRegisteredAt) return row.entryNumber;
  return `${row.entryNumber}\n${formatNairobiDateTime(row.entryRegisteredAt)}`;
}

function statusText(row: DoStatusListRow): { text: string; missing: boolean } {
  const current = doCurrentStatus({ lodged: row.lodged, telexConfirmed: row.telexConfirmed });
  const deposit = depositPending({ depositNeeded: row.depositNeeded, hasDepositProof: row.hasDepositProof }) ? " · Deposit Pending" : "";
  return { text: `${current}${deposit}`, missing: current.endsWith("No Telex") };
}

export function toDoStatusPdfRow(row: DoStatusListRow, today: string): DoStatusPdfRow {
  const storage = storageText(row);
  const status = statusText(row);
  const gate = row.gateInDate ? `${formatDisplayDate(row.gateInDate)}${row.gateEstimated ? " Est." : ""}` : "—";
  const badge = row.containerBadge ? ` ${row.containerBadge}` : "";
  return {
    gateIn: gate,
    storage: storage.text,
    storageOverdue: storage.overdue,
    consignee: fieldConsigneeName(row.consigneeName),
    destination: row.destination || "—",
    station: row.clearanceLabel || "—",
    bl: `${row.blNumber}${badge}`,
    status: status.text,
    statusMissing: status.missing,
    entry: entryText(row),
    cargo: cargoText(row),
    shipping: shippingText(row),
    days: daysText(row, today),
  };
}
