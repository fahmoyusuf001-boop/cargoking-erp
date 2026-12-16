import { clockTime, daysBetween, isoDate, nairobiToday } from "@/lib/dates";
import { clientLabel } from "@/lib/office";
import { shippingLineLabel } from "@/lib/shipping-due";

/** Updates stores a registered customs entry as this status plus an entry number. */
export function entryRegistered(row: { entryStatus?: string | null; officeEntryNumber?: string | null }): boolean {
  return row.entryStatus === "REGISTERED" && Boolean((row.officeEntryNumber || "").trim());
}

/** Delivery Order stores D.O. Issued on the D.O. record. The D.O Issued tab only lists files that are also discharged or gated in. */
export function doIssued(record: { issued?: boolean | null } | null | undefined): boolean {
  return Boolean(record?.issued);
}

export function onDeliveryBoard(row: {
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): boolean {
  if (row.gateInDate || row.dischargeDate) return true;
  return Boolean(row.containers?.some((container) => container.gatedInDate || container.dischargeDate));
}

/** Same files as Delivery Order → D.O Issued: the issued tick, on a discharged or gated-in file. */
export function doIssuedOnDeliveryTab(row: {
  issued?: boolean | null;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): boolean {
  return doIssued(row) && onDeliveryBoard(row);
}

export function loadingEligible(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  loaded?: boolean;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): boolean {
  return entryRegistered(row) && doIssuedOnDeliveryTab(row) && !row.loaded;
}

export type MissingPiece = "do" | "entry";

/** Exactly one of the two is done. `do` means the D.O. is still missing. `entry` means the entry is still missing. */
export function missingPiece(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): MissingPiece | null {
  const entry = entryRegistered(row);
  const issued = doIssuedOnDeliveryTab(row);
  if (entry && !issued) return "do";
  if (issued && !entry) return "entry";
  return null;
}

export type QueueBucket = "awaiting" | "pending" | "delivered" | "out";

/** No start date. Pending needs both. Awaiting is exactly one of entry or D.O. */
export function queueBucket(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  loaded?: boolean;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): QueueBucket {
  const entry = entryRegistered(row);
  const issued = doIssuedOnDeliveryTab(row);
  if (entry && issued) return row.loaded ? "delivered" : "pending";
  if (entry || issued) return "awaiting";
  return "out";
}

/** Days wait from the earlier of the entry date and the D.O. date, counting only the one that has happened. */
export function waitingSince(row: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  issued?: boolean | null;
  entryRegisteredAt?: Date | string | null;
  issuedAt?: Date | string | null;
  gateInDate?: Date | string | null;
  dischargeDate?: Date | string | null;
  containers?: { gatedInDate?: Date | string | null; dischargeDate?: Date | string | null }[] | null;
}): string | null {
  const dates: string[] = [];
  if (entryRegistered(row)) {
    const entry = isoDate(row.entryRegisteredAt ?? null);
    if (entry) dates.push(entry);
  }
  if (doIssuedOnDeliveryTab(row)) {
    const issued = isoDate(row.issuedAt ?? null);
    if (issued) dates.push(issued);
  }
  dates.sort();
  return dates[0] || null;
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

/** The consignee name stored on the file. Same record Delivery Order and Updates show. */
export function fieldConsigneeName(name: string | null | undefined): string {
  const cleaned = (name || "").trim();
  return cleaned || "—";
}

/** Drop a leading or trailing comma or space. The stored BL number is left as it is. */
export function displayBlNumber(value: string | null | undefined): string {
  const cleaned = (value || "").replace(/^[\s,;:.|/\\_-]+|[\s,;:.|/\\_-]+$/g, "");
  return cleaned || "—";
}

/** The saved shipping line. Known short codes use their line name. A blank line stays unknown. The BL number is not used. */
export function fieldShippingLine(name: string | null | undefined): string {
  return shippingLineLabel(name);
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

export type FieldPanel = { open: boolean; generation: number };

/** Cancel, and a second click on the opener, both close the form and drop what was typed. */
export function nextFieldPanel(state: FieldPanel, action: "toggle" | "cancel"): FieldPanel {
  if (action === "cancel" || state.open) return { open: false, generation: state.generation + 1 };
  return { open: true, generation: state.generation };
}

export function fieldRowMatches(row: {
  blNumber: string;
  client: string;
  consignee: string;
  entryNumber: string;
  containerText: string;
  shippingLine: string;
  loadedByName: string;
  trucks: string;
  confirmedByName: string;
  notes: string;
  followUps: { chasedByName: string; note: string }[];
}, q: string, client: string): boolean {
  if (client && row.client !== client) return false;
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [row.blNumber, row.client, row.consignee, row.entryNumber, row.containerText, row.shippingLine, row.loadedByName, row.trucks, row.confirmedByName, row.notes, ...row.followUps.map((item) => `${item.chasedByName} ${item.note}`)].join(" ").toLowerCase();
  return query.split(/\s+/).filter(Boolean).every((part) => hay.includes(part));
}

/** Larger type for a short list, down to 7pt when the page is full. Wider tables step down half a point. */
export function fieldPdfFontSize(rowCount: number, columnCount: number): number {
  const byRows = rowCount <= 6 ? 12 : rowCount <= 14 ? 10 : rowCount <= 28 ? 8.5 : rowCount <= 45 ? 7.5 : 7;
  const wide = columnCount >= 9 ? 0.5 : columnCount >= 8 ? 0.25 : 0;
  return Math.max(7, Math.round((byRows - wide) * 10) / 10);
}

/** Widths add up to the printable page width. Nothing is left over and nothing is dropped. */
export function fieldPdfColumnWidths(weights: number[], contentWidth: number): number[] {
  const sum = weights.reduce((total, weight) => total + weight, 0) || 1;
  const widths = weights.map((weight) => Math.floor((weight / sum) * contentWidth * 100) / 100);
  const used = widths.reduce((total, width) => total + width, 0);
  widths[widths.length - 1] = Math.round((widths[widths.length - 1] + (contentWidth - used)) * 100) / 100;
  return widths;
}

export function awaitingPdfSections<T extends { missing: "do" | "entry" | null; days: number | null }>(rows: T[]): { title: string; tone: "amber" | "red"; rows: T[] }[] {
  const byDays = (left: T, right: T) => (right.days ?? -1) - (left.days ?? -1);
  return [
    { title: "ENTRY READY – NO D.O.", tone: "amber", rows: rows.filter((row) => row.missing === "do").sort(byDays) },
    { title: "D.O. READY – NO ENTRY", tone: "red", rows: rows.filter((row) => row.missing === "entry").sort(byDays) },
  ];
}

export function containerSummary(numbers: string[]): string {
  const clean = numbers.map((number) => number.trim()).filter(Boolean);
  if (!clean.length) return "0";
  return `${clean.length} · ${clean.join(", ")}`;
}
