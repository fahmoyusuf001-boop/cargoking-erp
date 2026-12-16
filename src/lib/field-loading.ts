import { clockTime, daysBetween, isoDate, nairobiToday } from "@/lib/dates";
import { clientLabel } from "@/lib/office";

/** Updates stores a registered customs entry as this status plus an entry number. */
export function entryRegistered(row: { entryStatus?: string | null; officeEntryNumber?: string | null }): boolean {
  return row.entryStatus === "REGISTERED" && Boolean((row.officeEntryNumber || "").trim());
}

/** Delivery Order stores D.O. Issued on the D.O. record. */
export function doIssued(record: { issued?: boolean | null } | null | undefined): boolean {
  return Boolean(record?.issued);
}

export function loadingEligible(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  loaded?: boolean;
}): boolean {
  return entryRegistered(row) && Boolean(row.issued) && !row.loaded;
}

/** Registered entry, D.O. not issued. Age of the file does not matter. */
export function awaitingDo(row: { entryStatus?: string | null; officeEntryNumber?: string | null; issued?: boolean | null }): boolean {
  return entryRegistered(row) && !doIssued({ issued: row.issued });
}

export type QueueBucket = "awaiting" | "pending" | "delivered" | "out";

/** Same rule for a file registered years ago and one registered today. There is no start date. */
export function queueBucket(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  loaded?: boolean;
}): QueueBucket {
  if (!entryRegistered(row)) return "out";
  if (!doIssued({ issued: row.issued })) return "awaiting";
  return row.loaded ? "delivered" : "pending";
}

export function daysSinceDo(issuedAt: Date | string | null | undefined, today = nairobiToday()): number | null {
  const from = isoDate(issuedAt ?? null);
  if (!from || !today) return null;
  return Math.max(0, daysBetween(from, today));
}

/** Waiting longer than two days since the D.O. was issued. */
export function loadingLate(days: number | null): boolean {
  return days != null && days > 2;
}

export function fieldClientName(row: { officeClient?: string | null; officeClientOther?: string | null; clientName?: string | null; consigneeName?: string | null }): string {
  return clientLabel(row.officeClient, row.officeClientOther) || (row.clientName || "").trim() || (row.consigneeName || "").trim() || "—";
}

export function loadingDateIssue(value: string | null | undefined, today = nairobiToday()): string | null {
  const iso = isoDate(value || "");
  if (!iso) return "Loading date is required";
  if (today && iso > today) return "Loading date cannot be in the future";
  return null;
}

export function confirmLoadingIssues(input: { loadedOn?: string | null; loadedBy?: string | null; today?: string }): string[] {
  const issues: string[] = [];
  const date = loadingDateIssue(input.loadedOn, input.today ?? nairobiToday());
  if (date) issues.push(date);
  if (!(input.loadedBy || "").trim()) issues.push("Who loaded is required");
  return issues;
}

export function followUpIssues(input: { chasedAt?: string | null; chasedBy?: string | null; note?: string | null; now?: Date }): string[] {
  const issues: string[] = [];
  const when = clockTime(input.chasedAt || "");
  if (!when) issues.push("Follow-up date and time are required");
  else if (when.getTime() > (input.now ?? new Date()).getTime() + 60_000) issues.push("Follow-up time cannot be in the future");
  if (!(input.chasedBy || "").trim()) issues.push("Who chased is required");
  const note = (input.note || "").trim();
  if (note.length < 3) issues.push("A short note is required");
  else if (note.length > 240) issues.push("Keep the note under 240 characters");
  return issues;
}

export function undoLoadingIssue(reason: string | null | undefined): string | null {
  if ((reason || "").trim().length < 8) return "Give a reason of at least 8 characters";
  return null;
}

export function loadedByChoice(fields: Record<string, string>, staff: { id: string; name: string }[]): { name: string; userId: string | null } {
  const typed = (fields.loadedByName || "").trim();
  if (typed) return { name: typed, userId: null };
  const person = staff.find((item) => item.id === (fields.loadedById || ""));
  if (!person) return { name: "", userId: null };
  return { name: person.name, userId: person.id };
}

/** Optional truck numbers, one per container when the form sent them, plus any extra text. */
export function trucksFromFields(fields: Record<string, string>): string {
  const lines: string[] = [];
  const keys = Object.keys(fields).filter((key) => /^truck_\d+$/.test(key)).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));
  for (const key of keys) {
    const truck = fields[key].trim();
    if (!truck) continue;
    const container = (fields[`container_${key.slice(6)}`] || "").trim();
    lines.push(container ? `${container} ${truck}` : truck);
  }
  const extra = (fields.trucks || "").trim();
  if (extra) lines.push(extra);
  return lines.join("; ");
}

export function containerSummary(numbers: string[]): string {
  const clean = numbers.map((number) => number.trim()).filter(Boolean);
  if (!clean.length) return "0";
  return `${clean.length} · ${clean.join(", ")}`;
}
