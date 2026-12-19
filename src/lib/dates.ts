const NAIROBI = "Africa/Nairobi";
/** Nairobi is UTC+3 all year. datetime-local values are this wall clock. */
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

function nairobiParts(value: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: NAIROBI,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return { year: part("year"), month: part("month"), day: part("day"), hour: part("hour"), minute: part("minute") };
}

/** Calendar day in Nairobi. A date-only string stays that day. A real instant uses the Nairobi date, not the UTC date. */
export function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) {
      const dd = dmy[1].padStart(2, "0");
      const mm = dmy[2].padStart(2, "0");
      return `${dmy[3]}-${mm}-${dd}`;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return nairobiToday(parsed);
  }
  return nairobiToday(value);
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function addDays(iso: string, days: number): string {
  const dt = parseISODate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const ms = parseISODate(toIso).getTime() - parseISODate(fromIso).getTime();
  return Math.round(ms / 86_400_000);
}

/** Wall-clock value for a datetime-local input, in Nairobi. */
export function nairobiDateTimeLocal(value: Date = new Date()): string {
  const part = nairobiParts(value);
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}`;
}

/** Read a datetime-local value as Nairobi time and return the UTC instant to store. */
export function clockTime(value: string): Date | null {
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  if (!match) return null;
  const wall = new Date(`${match[1]}T${match[2]}:${match[3]}:00.000Z`);
  if (Number.isNaN(wall.getTime())) return null;
  return new Date(wall.getTime() - EAT_OFFSET_MS);
}

/**
 * A datetime-local value used to be saved with new Date(value) on a UTC server,
 * so the Nairobi digits were stored as UTC and later displayed three hours late.
 * When those stored digits match the audit's Nairobi minute, return the instant
 * with the three hours taken off. A value that is already a real UTC instant is left alone.
 */
export function correctMisstoredNairobiClock(stored: Date, provenAt: Date): Date | null {
  if (Number.isNaN(stored.getTime()) || Number.isNaN(provenAt.getTime())) return null;
  if (stored.getUTCSeconds() !== 0 || stored.getUTCMilliseconds() !== 0) return null;
  if (Math.abs(stored.getTime() - provenAt.getTime()) <= 5 * 60 * 1000) return null;
  const digits = stored.toISOString().slice(0, 16);
  const proven = nairobiDateTimeLocal(provenAt);
  const gap = Math.abs(new Date(`${digits}:00.000Z`).getTime() - new Date(`${proven}:00.000Z`).getTime());
  if (gap > 5 * 60 * 1000) return null;
  return new Date(stored.getTime() - EAT_OFFSET_MS);
}

/** Compact timestamp for history and lists: 2026-12-11 20:19 in Nairobi. */
export function formatNairobiStamp(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const part = nairobiParts(date);
  return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
}

export function formatNairobiDateTime(value: Date | string): string {
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: NAIROBI,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value))} EAT`;
}

export function nairobiToday(now = new Date()): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return "";
  const part = nairobiParts(now);
  return `${part.year}-${part.month}-${part.day}`;
}

/** A real instant, or null when the value is missing or not a date. */
export function asDate(value: Date | string | null | undefined): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function etaMonthKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return iso.slice(0, 7);
}

export function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  const name = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
  return `${name} ${y}`;
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}`;
}

/** Inclusive start and exclusive end of a Nairobi calendar month, as UTC instants. */
export function monthRange(key: string): { start: Date; end: Date } {
  const [y, m] = key.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - EAT_OFFSET_MS);
  const end = new Date(Date.UTC(y, m, 1) - EAT_OFFSET_MS);
  return { start, end };
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export function parseMonthQuery(input: string, today = nairobiToday()): string | null {
  const q = input.trim().toLowerCase().replace(/,/g, "");
  if (!q) return null;
  if (q === "this month" || q === "current") return today.slice(0, 7);
  const iso = q.match(/^(\d{4})-(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const slash = q.match(/^(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[2]}-${slash[1].padStart(2, "0")}`;
  const named = q.match(/^([a-z]+)\s+(\d{4})$/);
  if (named && MONTHS[named[1]]) {
    return `${named[2]}-${String(MONTHS[named[1]]).padStart(2, "0")}`;
  }
  return null;
}

export function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}
