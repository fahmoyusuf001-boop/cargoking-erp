import { nairobiToday } from "@/lib/dates";
import { previousMonthKey } from "@/lib/office";

export const MONTHLY_REPORT_RECIPIENTS = [
  "cargokingken@gmail.com",
  "fahmoyusuf001@gmail.com",
  "info@cargokingexp.co.ke",
] as const;

/** First automatic month. Older months are not backfilled. */
export const MONTHLY_REPORT_FIRST_MONTH = "2026-12";
export const MONTHLY_REPORT_HOUR = 7;
export const MONTHLY_REPORT_LOCK_KEY = 842164277;

export function nairobiHour(now = new Date()): number {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number(hour);
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, 1)).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function monthlyReportFileName(monthKey: string): string {
  return `Cargoking_Monthly_Reports_${monthKey}.xlsx`;
}

export function monthlyReportSubject(monthKey: string): string {
  return `Cargoking monthly reports ${monthLabel(monthKey)}`;
}

/** Previous complete month, only from 07:00 EAT on the 1st onward, and never before December 2026. */
export function monthlyReportDue(now = new Date()): string | null {
  const today = nairobiToday(now);
  if (!today) return null;
  if (today.endsWith("-01") && nairobiHour(now) < MONTHLY_REPORT_HOUR) return null;
  const monthKey = previousMonthKey(today);
  if (monthKey < MONTHLY_REPORT_FIRST_MONTH) return null;
  return monthKey;
}

export function monthlyReportPreview(monthKey: string, summary: { name: string; rows: number; total: string; notes: string }[]): { subject: string; text: string; html: string } {
  const subject = monthlyReportSubject(monthKey);
  const lines = summary.map((row) => `${row.name}: ${row.rows} row${row.rows === 1 ? "" : "s"}${row.total ? ` · ${row.total}` : ""}${row.notes ? ` · ${row.notes}` : ""}`);
  const text = [
    `Cargoking ERP monthly reports for ${monthLabel(monthKey)}.`,
    "The Excel workbook is attached, with one sheet per report.",
    "",
    ...lines,
  ].join("\n");
  const html = `<p>Cargoking ERP monthly reports for <b>${monthLabel(monthKey)}</b>.</p><p>The Excel workbook is attached, with one sheet per report.</p><ul>${summary.map((row) => `<li>${row.name}: ${row.rows} row${row.rows === 1 ? "" : "s"}${row.total ? ` · ${row.total}` : ""}${row.notes ? ` · ${row.notes}` : ""}</li>`).join("")}</ul>`;
  return { subject, text, html };
}
