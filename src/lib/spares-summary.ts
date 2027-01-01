import { addDays, daysBetween, nairobiToday, shiftMonth } from "@/lib/dates";
import { SPARES_STORE_NAME } from "@/lib/spares";

export const SPARE_PERIODS = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "custom", label: "Custom" },
] as const;

export type SparePeriodKey = (typeof SPARE_PERIODS)[number]["key"];

export type SparePeriod = { key: SparePeriodKey; from: string; to: string; label: string };

function mondayOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  const back = day === 0 ? 6 : day - 1;
  return addDays(iso, -back);
}

function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

function monthEnd(iso: string): string {
  const next = shiftMonth(iso.slice(0, 7), 1);
  return addDays(`${next}-01`, -1);
}

/** Inclusive Nairobi date range for the Summary period filter. Weeks start on Monday. */
export function sparePeriodRange(input: { period?: string; from?: string; to?: string; today?: string }): SparePeriod {
  const today = input.today || nairobiToday();
  const key = (SPARE_PERIODS.some((item) => item.key === input.period) ? input.period : "month") as SparePeriodKey;
  if (key === "today") return { key, from: today, to: today, label: `Today · ${today}` };
  if (key === "week") {
    const from = mondayOf(today);
    return { key, from, to: today, label: `This week · ${from} to ${today}` };
  }
  if (key === "last-month") {
    const last = shiftMonth(today.slice(0, 7), -1);
    const from = `${last}-01`;
    const to = monthEnd(from);
    return { key, from, to, label: `Last month · ${from} to ${to}` };
  }
  if (key === "custom") {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(input.from || "") ? String(input.from) : monthStart(today);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(input.to || "") ? String(input.to) : today;
    const start = from <= to ? from : to;
    const end = from <= to ? to : from;
    return { key, from: start, to: end, label: `Custom · ${start} to ${end}` };
  }
  return { key: "month", from: monthStart(today), to: today, label: `This month · ${monthStart(today)} to ${today}` };
}

export function spareLastTwelveMonths(today = nairobiToday()): string[] {
  const current = today.slice(0, 7);
  return Array.from({ length: 12 }, (_, index) => shiftMonth(current, index - 11));
}

export function spareDateInRange(value: Date | string | null | undefined, from: string, to: string): boolean {
  if (!value) return false;
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : nairobiToday(value instanceof Date ? value : new Date(value));
  return Boolean(day) && day >= from && day <= to;
}

export function spareMonthKey(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : nairobiToday(value instanceof Date ? value : new Date(value));
  return day ? day.slice(0, 7) : null;
}

/** Sold date is the invoice date. A sale that is not invoiced yet is not a sale. */
export function spareSoldAt(issue: {
  kind: string;
  status: string;
  invoiceStatus?: string | null;
  invoicedAt?: Date | string | null;
  decidedAt?: Date | string | null;
}): Date | null {
  if (issue.status !== "APPROVED") return null;
  if (issue.kind === "SALE" && issue.invoiceStatus !== "INVOICED") return null;
  const raw = issue.invoicedAt || issue.decidedAt;
  if (!raw) return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function spareCreditAgingBucket(dueDate: string, today: string): "notDue" | "d1to7" | "d8to30" | "d30plus" {
  const overdueDays = daysBetween(dueDate, today);
  if (overdueDays <= 0) return "notDue";
  if (overdueDays <= 7) return "d1to7";
  if (overdueDays <= 30) return "d8to30";
  return "d30plus";
}

export function spareIsSlowMoving(lastSold: string | null, today: string, qty: number): boolean {
  if (qty <= 0) return false;
  if (!lastSold) return true;
  return daysBetween(lastSold, today) >= 60;
}

export function spareMarginPct(salesKes: number, profitKes: number): number {
  if (!salesKes) return 0;
  return Math.round((profitKes / salesKes) * 1000) / 10;
}

export function spareSummaryFileName(period: SparePeriod, ext: "pdf" | "xlsx"): string {
  return `${SPARES_STORE_NAME} Summary ${period.from} to ${period.to}.${ext}`;
}

export function sparePeriodBounds(period: SparePeriod): { start: Date; end: Date } {
  return {
    start: new Date(`${period.from}T00:00:00.000+03:00`),
    end: new Date(`${addDays(period.to, 1)}T00:00:00.000+03:00`),
  };
}
