import { formatDisplayDate, isoDate, nairobiDateTimeLocal, nairobiToday } from "@/lib/dates";
import { FIELD_YARDS, UNASSIGNED_YARD, fieldYardTabs } from "@/lib/field-loading";
import { destinationLabel } from "@/lib/office";

export const OWN_FLEET_SETTINGS_KEY = "ownFleetLightLoads";
export const OWN_FLEET_DIGEST_KIND = "own-fleet-digest";
export const OWN_FLEET_DIGEST_SLOT = "08";
export const OWN_FLEET_DIGEST_HOUR = 8;
export const DEFAULT_OWN_FLEET_WEIGHT_KG = 25_000;
export const OWN_FLEET_ALLOCATOR_LABEL = "Own-fleet allocator";
export const OWN_FLEET_ENTRY_PENDING_LABEL = "Entry registered — D.O. pending, push for D.O.";
export const OWN_FLEET_READY_LABEL = "Ready to load";

export type OwnFleetNoticeStage = "entry_pending" | "ready";

export type OwnFleetDestinationRule = {
  name: string;
  anyWeight: boolean;
  weightThresholdKg: number | null;
};

export type OwnFleetSettings = {
  destinations: OwnFleetDestinationRule[];
  allowedTruckOwners: string[];
};

/** Exact Truck.ownerName values allowed on a reserved CK container. */
export const DEFAULT_OWN_FLEET_TRUCK_OWNERS = [
  "CARGOKING EXPRESS LTD",
  "YUSUF ABDULLAHI NEXUS",
  "ANZAL(CKING)",
  "MERYAM/CKING",
  "BULLE/CKING",
];

export type OwnFleetStage = "awaiting" | "pending" | "gateout";

export type OwnFleetMatchRow = {
  containerId: string;
  containerNumber: string;
  specialTag?: string | null;
  blId: string;
  blNumber: string;
  client: string;
  consignee: string;
  partyLabel: string;
  entryLabel: string;
  weightKg: number | null;
  destination: string;
  stage: OwnFleetStage;
  stageLabel: string;
  missing: "do" | "entry" | null;
  noticeStage: OwnFleetNoticeStage | null;
  station: string;
  stationKey: string;
  stationBadge: string;
  daysSinceDo: number | null;
  reservedByName: string | null;
  reservedAt: Date | string | null;
  reservedById: string | null;
};

export const DEFAULT_OWN_FLEET_DESTINATIONS: OwnFleetDestinationRule[] = [
  { name: "ATHI RIVER", anyWeight: true, weightThresholdKg: null },
  { name: "NAIROBI", anyWeight: false, weightThresholdKg: DEFAULT_OWN_FLEET_WEIGHT_KG },
];

export const DEFAULT_OWN_FLEET_SETTINGS: OwnFleetSettings = {
  destinations: DEFAULT_OWN_FLEET_DESTINATIONS.map((row) => ({ ...row })),
  allowedTruckOwners: [...DEFAULT_OWN_FLEET_TRUCK_OWNERS],
};

export function defaultRuleForDestination(name: string): OwnFleetDestinationRule {
  const town = name.trim().replace(/\s+/g, " ").toUpperCase();
  if (isAthiRiverFamily(town)) return { name: town || "ATHI RIVER", anyWeight: true, weightThresholdKg: null };
  return { name: town, anyWeight: false, weightThresholdKg: DEFAULT_OWN_FLEET_WEIGHT_KG };
}

export function parseOwnFleetSettings(value: unknown): OwnFleetSettings {
  if (!value || typeof value !== "object") {
    return {
      destinations: DEFAULT_OWN_FLEET_DESTINATIONS.map((row) => ({ ...row })),
      allowedTruckOwners: [...DEFAULT_OWN_FLEET_TRUCK_OWNERS],
    };
  }
  const raw = value as { destinations?: unknown; weightThresholdKg?: unknown; allowedTruckOwners?: unknown };
  const fallbackThreshold = parseWeightThresholdKg(raw.weightThresholdKg) ?? DEFAULT_OWN_FLEET_WEIGHT_KG;
  const destinations = normalizeDestinationRules(raw.destinations, fallbackThreshold);
  const allowedTruckOwners = raw.allowedTruckOwners == null ? [...DEFAULT_OWN_FLEET_TRUCK_OWNERS] : normalizeAllowedTruckOwners(raw.allowedTruckOwners);
  return {
    destinations: destinations.length ? destinations : DEFAULT_OWN_FLEET_DESTINATIONS.map((row) => ({ ...row })),
    allowedTruckOwners: allowedTruckOwners.length ? allowedTruckOwners : [...DEFAULT_OWN_FLEET_TRUCK_OWNERS],
  };
}

export function normalizeAllowedTruckOwners(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : String(value ?? "").split(/[\n,;]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rows) {
    const name = String(item ?? "").trim().replace(/\s+/g, " ").toUpperCase();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** Match Truck.ownerName only: trimmed and case-insensitive, spelling otherwise exact. */
export function truckOwnerNameAllowed(ownerName: string | null | undefined, allowed: string[] = DEFAULT_OWN_FLEET_TRUCK_OWNERS): boolean {
  const key = (ownerName || "").trim().replace(/\s+/g, " ").toUpperCase();
  if (!key) return false;
  return allowed.some((name) => name.trim().replace(/\s+/g, " ").toUpperCase() === key);
}

export function reservedTruckIssue(input: {
  containerNumber?: string | null;
  reservedByName?: string | null;
  ownerName?: string | null;
  otherTruck?: boolean;
  allowedOwners?: string[];
}): string | null {
  const reservedBy = (input.reservedByName || "").trim();
  if (!reservedBy) return null;
  const allowed = input.allowedOwners?.length ? input.allowedOwners : DEFAULT_OWN_FLEET_TRUCK_OWNERS;
  const container = (input.containerNumber || "").trim() || "This container";
  const owners = allowed.join(", ");
  if (input.otherTruck || !truckOwnerNameAllowed(input.ownerName, allowed)) {
    return `${container} is reserved for CK trucks by ${reservedBy}. Only trucks owned by ${owners} can be assigned. Release the reservation first to use another truck.`;
  }
  return null;
}

export function trucksForReservedContainer<T extends { ownerName?: string | null }>(trucks: T[], reserved: boolean, allowedOwners: string[]): T[] {
  if (!reserved) return trucks;
  const allowed = allowedOwners.length ? allowedOwners : DEFAULT_OWN_FLEET_TRUCK_OWNERS;
  return trucks.filter((truck) => truckOwnerNameAllowed(truck.ownerName, allowed));
}

export function normalizeDestinationRules(value: unknown, fallbackThreshold = DEFAULT_OWN_FLEET_WEIGHT_KG): OwnFleetDestinationRule[] {
  const rows = Array.isArray(value) ? value : String(value ?? "").split(/[\n,;]+/).map((name) => ({ name }));
  const seen = new Set<string>();
  const out: OwnFleetDestinationRule[] = [];
  for (const item of rows) {
    const raw = item && typeof item === "object" ? item as { name?: unknown; anyWeight?: unknown; weightThresholdKg?: unknown } : { name: item, anyWeight: undefined, weightThresholdKg: undefined };
    const name = String(raw.name ?? "").trim().replace(/\s+/g, " ").toUpperCase();
    const key = destinationMatchKey(name);
    if (!name || !key || seen.has(key)) continue;
    seen.add(key);
    const defaults = defaultRuleForDestination(name);
    const anyWeight = raw.anyWeight == null ? defaults.anyWeight : raw.anyWeight === true || raw.anyWeight === "1" || raw.anyWeight === "yes" || raw.anyWeight === "on";
    const threshold = parseWeightThresholdKg(raw.weightThresholdKg) ?? fallbackThreshold ?? defaults.weightThresholdKg ?? DEFAULT_OWN_FLEET_WEIGHT_KG;
    out.push({
      name,
      anyWeight,
      weightThresholdKg: anyWeight ? null : threshold,
    });
  }
  return out;
}

export function normalizeDestinationList(value: unknown): string[] {
  return normalizeDestinationRules(value).map((row) => row.name);
}

export function parseWeightThresholdKg(value: unknown): number | null {
  const kg = Number(String(value ?? "").replace(/,/g, "").trim());
  if (!Number.isFinite(kg) || kg <= 0 || kg > 100_000) return null;
  return Math.round(kg);
}

/** Letters and digits only, so Athi-River and ATHI RIVER compare as the same town. */
export function destinationMatchKey(value: string | null | undefined): string {
  return (value || "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function destinationWords(value: string | null | undefined): string {
  return (value || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function isNairobiFamily(configured: string): boolean {
  const key = destinationMatchKey(configured);
  return key === "NAIROBI" || key === "ICDNAIROBI" || key === "NAIROBIICD" || key === "EMBAKASI" || key === "ICDEMBAKASI" || key === "EMBAKASIICD";
}

export function isAthiRiverFamily(configured: string): boolean {
  const key = destinationMatchKey(configured);
  return key === "ATHIRIVER" || key === "ICDATHIRIVER" || key === "ATHIRIVERICD";
}

function nairobiHit(destination: string): boolean {
  const words = destinationWords(destination);
  const key = destinationMatchKey(destination);
  if (!words) return false;
  if (/\bNAIROBI\b/.test(words) || /\bEMBAKASI\b/.test(words)) return true;
  return key.includes("NAIROBI") || key.includes("EMBAKASI");
}

function athiRiverHit(destination: string): boolean {
  const words = destinationWords(destination);
  const key = destinationMatchKey(destination);
  if (!words) return false;
  if (/\bATHI\s+RIVER\b/.test(words)) return true;
  return key.includes("ATHIRIVER");
}

function configuredHit(destination: string, configured: string): boolean {
  const destKey = destinationMatchKey(destination);
  const destWords = destinationWords(destination);
  const townKey = destinationMatchKey(configured);
  const townWords = destinationWords(configured);
  if (!destKey || !townKey) return false;
  if (destKey === townKey) return true;
  if (destWords === townWords) return true;
  if (` ${destWords} `.includes(` ${townWords} `)) return true;
  if (destKey === `ICD${townKey}` || destKey === `${townKey}ICD`) return true;
  return false;
}

export function destinationRuleFor(destination: string | null | undefined, rules: OwnFleetDestinationRule[] = DEFAULT_OWN_FLEET_DESTINATIONS): OwnFleetDestinationRule | null {
  const dest = (destination || "").trim();
  if (!dest || dest === "—") return null;
  for (const rule of rules) {
    if (isNairobiFamily(rule.name) && nairobiHit(dest)) return rule;
    if (isAthiRiverFamily(rule.name) && athiRiverHit(dest)) return rule;
    if (configuredHit(dest, rule.name)) return rule;
  }
  return null;
}

/** Inland own-fleet destinations, including ICD Nairobi / Embakasi and Athi River ICD spellings. */
export function destinationMatchesOwnFleet(destination: string | null | undefined, configured: string[] | OwnFleetDestinationRule[] = DEFAULT_OWN_FLEET_DESTINATIONS): boolean {
  const rules = configured.map((item) => typeof item === "string" ? defaultRuleForDestination(item) : item);
  return destinationRuleFor(destination, rules) != null;
}

/** Download name for a printed light-load list. Date is DD-MM-YYYY in Nairobi. */
export function ownFleetPdfFileName(day: string, count: number): string {
  return `CK LIGHT LOADS ${formatDisplayDate(day).replace(/\//g, "-")} (${count}).pdf`;
}

/** Consignee when present. Otherwise the client, labelled as client. */
export function ownFleetPartyLabel(consignee: string | null | undefined, client: string | null | undefined): string {
  const name = (consignee || "").trim();
  if (name && name !== "—") return name;
  const fallback = (client || "").trim();
  if (!fallback || fallback === "—") return "Client: —";
  return `Client: ${fallback}`;
}

/** Entry number and Nairobi registration date, or No entry yet. */
export function ownFleetEntryLabel(entryNumber: string | null | undefined, registeredAt: Date | string | null | undefined): string {
  const number = (entryNumber || "").trim();
  if (!number) return "No entry yet";
  const day = isoDate(registeredAt ?? null);
  if (!day) return number;
  return `${number} - ${formatDisplayDate(day)}`;
}

export function containerWeightKg(value: unknown): number | null {
  if (value == null || value === "") return null;
  const kg = Number(typeof value === "object" && value && "toString" in value ? (value as { toString(): string }).toString() : value);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  return kg;
}

/** Light loads are strictly under the threshold. Unknown weight is not a match. */
export function isLightOwnFleetWeight(weightKg: unknown, thresholdKg = DEFAULT_OWN_FLEET_WEIGHT_KG): boolean {
  const kg = containerWeightKg(weightKg);
  if (kg == null) return false;
  return kg < thresholdKg;
}

/** Athi River defaults to any weight. Nairobi and other towns use the per-destination threshold. */
export function weightFitsOwnFleetRule(weightKg: unknown, rule: OwnFleetDestinationRule): boolean {
  if (rule.anyWeight) return true;
  return isLightOwnFleetWeight(weightKg, rule.weightThresholdKg ?? DEFAULT_OWN_FLEET_WEIGHT_KG);
}

export function ownFleetStageLabel(stage: OwnFleetStage, missing: "do" | "entry" | null): string {
  if (stage === "pending") return "Pending Loading";
  if (stage === "gateout") return "Awaiting Gate Out";
  if (missing === "do") return OWN_FLEET_ENTRY_PENDING_LABEL;
  if (missing === "entry") return "Awaiting D.O. or Entry · Entry missing";
  return "Awaiting D.O. or Entry";
}

export function ownFleetNoticeStage(stage: OwnFleetStage, missing: "do" | "entry" | null): OwnFleetNoticeStage | null {
  if (stage === "pending") return "ready";
  if (stage === "awaiting" && missing === "do") return "entry_pending";
  return null;
}

export function sortOwnFleetMatches<T extends { stage: OwnFleetStage; missing?: "do" | "entry" | null; weightKg: number | null; containerNumber: string }>(rows: T[]): T[] {
  const rank = (row: T) => {
    if (row.stage === "pending") return 0;
    if (row.stage === "awaiting" && row.missing === "do") return 1;
    if (row.stage === "awaiting") return 2;
    return 3;
  };
  return [...rows].sort((left, right) => {
    const stage = rank(left) - rank(right);
    if (stage) return stage;
    const leftKg = left.weightKg ?? Number.POSITIVE_INFINITY;
    const rightKg = right.weightKg ?? Number.POSITIVE_INFINITY;
    if (leftKg !== rightKg) return leftKg - rightKg;
    return left.containerNumber.localeCompare(right.containerNumber);
  });
}

export function containersNeedingStageMail(ids: string[], alreadySent: Iterable<string>): string[] {
  const sent = new Set([...alreadySent].map((id) => id.trim()).filter(Boolean));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const key = id.trim();
    if (!key || sent.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function containersNeedingReadyMail(readyIds: string[], alreadySent: Iterable<string>): string[] {
  return containersNeedingStageMail(readyIds, alreadySent);
}

export function ownFleetDigestDue(now: Date, lastDayKey: string | null | undefined): boolean {
  const hour = Number(nairobiDateTimeLocal(now).slice(11, 13));
  if (!Number.isFinite(hour) || hour < OWN_FLEET_DIGEST_HOUR) return false;
  const today = nairobiToday(now);
  return Boolean(today) && lastDayKey !== today;
}

export function alertEmailIssue(value: string | null | undefined): string | null {
  const email = (value || "").trim();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.includes(",")) return "Enter a valid extra alert email";
  return null;
}

export function normalizeAlertEmail(value: string | null | undefined): string | null {
  const email = (value || "").trim();
  if (!email) return null;
  if (alertEmailIssue(email)) return null;
  return email;
}

/** Login email plus the extra alert email when set. Identical addresses are sent once. */
export function ownFleetRecipientEmails(user: { email?: string | null; alertEmail?: string | null }): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [user.email, user.alertEmail]) {
    const email = (raw || "").trim();
    if (!email.includes("@")) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
}

export function ownFleetMailRecipients(users: { email?: string | null; alertEmail?: string | null; ownFleetAllocator?: boolean | null; active?: boolean | null; deletedAt?: Date | string | null }[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const user of users) {
    if (!user.ownFleetAllocator) continue;
    if (user.active === false) continue;
    if (user.deletedAt) continue;
    for (const email of ownFleetRecipientEmails(user)) {
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(email);
    }
  }
  return out;
}

export function groupOwnFleetDigest(rows: OwnFleetMatchRow[]): { ready: OwnFleetMatchRow[]; entryPending: OwnFleetMatchRow[]; other: OwnFleetMatchRow[] } {
  return {
    ready: rows.filter((row) => row.stage === "pending"),
    entryPending: rows.filter((row) => row.stage === "awaiting" && row.missing === "do"),
    other: rows.filter((row) => !(row.stage === "pending" || (row.stage === "awaiting" && row.missing === "do"))),
  };
}

/** Card and email station name. FOCUS is the friendly label for the FOC yard. */
export function ownFleetStationBadge(place: { key: string; label: string }): string {
  if (place.key === "foc") return "FOCUS";
  return place.label || "Unassigned";
}

export function ownFleetStationChips(rows: { stationKey: string; station: string }[]): { key: string; label: string; count: number }[] {
  return fieldYardTabs(rows.map((row) => ({ locationKey: row.stationKey, location: row.station })));
}

export function groupOwnFleetByStation(rows: OwnFleetMatchRow[]): { key: string; label: string; rows: OwnFleetMatchRow[] }[] {
  const groups = new Map<string, { label: string; rows: OwnFleetMatchRow[] }>();
  for (const row of rows) {
    const current = groups.get(row.stationKey) ?? { label: row.stationBadge, rows: [] };
    current.rows.push(row);
    groups.set(row.stationKey, current);
  }
  const order = [...FIELD_YARDS.map((yard) => yard.key), ...[...groups.keys()].filter((key) => key !== UNASSIGNED_YARD && !FIELD_YARDS.some((yard) => yard.key === key)).sort(), UNASSIGNED_YARD];
  return order.filter((key) => groups.has(key)).map((key) => ({ key, label: groups.get(key)!.label, rows: groups.get(key)!.rows }));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] || char);
}

function kgLabel(weightKg: number | null): string {
  if (weightKg == null) return "—";
  return `${Math.round(weightKg).toLocaleString("en-KE")} kg`;
}

function daysLabel(days: number | null): string {
  if (days == null) return "—";
  return String(days);
}

export function ownFleetReadySubject(row: Pick<OwnFleetMatchRow, "containerNumber" | "destination" | "weightKg">): string {
  return `CK truck load ready: ${row.containerNumber} · ${destinationLabel(row.destination)} · ${kgLabel(row.weightKg)}`;
}

export function ownFleetEntryPendingSubject(row: Pick<OwnFleetMatchRow, "containerNumber" | "destination" | "weightKg">): string {
  return `Entry registered, D.O. pending: ${row.containerNumber} · ${destinationLabel(row.destination)} · ${kgLabel(row.weightKg)}`;
}

export function ownFleetDigestSubject(count: number, today: string): string {
  return `Light loads for CK trucks · ${count} container${count === 1 ? "" : "s"} · ${today}`;
}

function mailRowsHtml(rows: OwnFleetMatchRow[], appUrl: string): string {
  if (!rows.length) return `<p style="margin:12px 0 0;color:#5c6d80;">None right now.</p>`;
  const body = rows.map((row) => `<tr>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;">${escapeHtml(row.containerNumber)}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;"><a href="${escapeHtml(appUrl)}/field-loading?q=${encodeURIComponent(row.blNumber)}" style="color:#12315c;">${escapeHtml(row.blNumber)}</a></td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;">${escapeHtml(row.partyLabel)}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;">${escapeHtml(row.entryLabel)}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;text-align:right;">${escapeHtml(kgLabel(row.weightKg))}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;">${escapeHtml(destinationLabel(row.destination))}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;">${escapeHtml(row.stageLabel)}</td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;"><b>Station: ${escapeHtml(row.stationBadge)}</b></td>
    <td style="padding:8px;border-bottom:1px solid #d5e1ee;text-align:right;">${escapeHtml(daysLabel(row.daysSinceDo))}</td>
  </tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:12px;font-size:13px;">
    <thead><tr>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Container</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">BL</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Consignee</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Entry</th>
      <th align="right" style="padding:8px;background:#f3f8fd;color:#12315c;">Weight</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Destination</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Stage</th>
      <th align="left" style="padding:8px;background:#f3f8fd;color:#12315c;">Station</th>
      <th align="right" style="padding:8px;background:#f3f8fd;color:#12315c;">Days since D.O.</th>
    </tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

function mailShell(input: { title: string; intro: string; bodyHtml: string; appUrl: string; logoUrl: string }): string {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f4f7fb;font-family:Segoe UI,sans-serif;color:#102033;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:24px 12px;"><tr><td align="center">
      <table role="presentation" width="720" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d5e1ee;border-radius:16px;padding:28px;max-width:720px;">
        <tr><td><img src="${escapeHtml(input.logoUrl)}" alt="CargoKing Express" width="220" style="display:block;max-width:220px;height:auto;" /></td></tr>
        <tr><td style="padding-top:18px;font-size:20px;font-weight:700;color:#12315c;">${escapeHtml(input.title)}</td></tr>
        <tr><td style="padding-top:8px;font-size:15px;line-height:1.5;">${escapeHtml(input.intro)}</td></tr>
        <tr><td>${input.bodyHtml}</td></tr>
        <tr><td style="padding-top:18px;"><a href="${escapeHtml(input.appUrl)}/" style="display:inline-block;background:#12315c;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:700;">Open the dashboard</a></td></tr>
        <tr><td style="padding-top:16px;font-size:13px;color:#5c6d80;">CARGOKING EXPRESS LTD · own-fleet allocation</td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
}

function mailTextLines(rows: OwnFleetMatchRow[]): string[] {
  return rows.map((row) =>
    `${row.containerNumber} | ${row.blNumber} | ${row.partyLabel} | ${row.entryLabel} | ${kgLabel(row.weightKg)} | ${destinationLabel(row.destination)} | ${row.stageLabel} | Station: ${row.stationBadge} | ${daysLabel(row.daysSinceDo)} days since D.O.`,
  );
}

export function ownFleetReadyMail(row: OwnFleetMatchRow, appUrl: string): { subject: string; text: string; html: string } {
  const subject = ownFleetReadySubject(row);
  const intro = `Station: ${row.stationBadge}. ${row.containerNumber} is ready to load for a Cargoking truck. Destination ${destinationLabel(row.destination)}, ${kgLabel(row.weightKg)}.`;
  const root = appUrl.replace(/\/$/, "");
  return {
    subject,
    text: [subject, "", intro, "", ...mailTextLines([row]), "", "Open the dashboard to reserve a load for a CK truck."].join("\n"),
    html: mailShell({ title: "Light load ready for a CK truck", intro, bodyHtml: mailRowsHtml([row], root), appUrl: root, logoUrl: `${root}/brand/logo.png` }),
  };
}

export function ownFleetEntryPendingMail(row: OwnFleetMatchRow, appUrl: string): { subject: string; text: string; html: string } {
  const subject = ownFleetEntryPendingSubject(row);
  const intro = `Station: ${row.stationBadge}. ${row.containerNumber} has a registered entry, but the D.O. is not issued yet. Push for the D.O. so this load can be planned for a CK truck.`;
  const root = appUrl.replace(/\/$/, "");
  return {
    subject,
    text: [subject, "", intro, "", ...mailTextLines([row]), "", "Open the dashboard to follow this container."].join("\n"),
    html: mailShell({ title: OWN_FLEET_ENTRY_PENDING_LABEL, intro, bodyHtml: mailRowsHtml([row], root), appUrl: root, logoUrl: `${root}/brand/logo.png` }),
  };
}

export function ownFleetDigestMail(rows: OwnFleetMatchRow[], today: string, appUrl: string, unknownWeight = 0): { subject: string; text: string; html: string } {
  const groups = groupOwnFleetDigest(rows);
  const subject = ownFleetDigestSubject(rows.length, today);
  const extra = unknownWeight > 0 ? ` ${unknownWeight} container${unknownWeight === 1 ? "" : "s"} with no weight.` : "";
  const intro = `Daily 8:00 AM Nairobi digest of inland loads for CARGOKING EXPRESS LTD trucks.${extra}`;
  const root = appUrl.replace(/\/$/, "");
  const stationBlock = (rowsForStage: OwnFleetMatchRow[]) => {
    if (!rowsForStage.length) return { text: ["None right now."], html: mailRowsHtml([], root) };
    const stations = groupOwnFleetByStation(rowsForStage);
    return {
      text: stations.flatMap((station) => [`Station: ${station.label}`, ...mailTextLines(station.rows)]),
      html: stations.map((station) => `<p style="margin:12px 0 0;font-weight:700;color:#12315c;">Station: ${escapeHtml(station.label)}</p>${mailRowsHtml(station.rows, root)}`).join(""),
    };
  };
  const ready = stationBlock(groups.ready);
  const entryPending = stationBlock(groups.entryPending);
  const other = stationBlock(groups.other);
  const text = [
    subject,
    "",
    intro,
    "",
    OWN_FLEET_READY_LABEL,
    ...ready.text,
    "",
    OWN_FLEET_ENTRY_PENDING_LABEL,
    ...entryPending.text,
    ...(groups.other.length ? ["", "Other matching loads", ...other.text] : []),
    "",
    "Open the dashboard to reserve a load for a CK truck.",
  ].join("\n");
  const bodyHtml = `
    <h3 style="margin:18px 0 0;color:#12315c;font-size:16px;">${OWN_FLEET_READY_LABEL}</h3>
    ${ready.html}
    <h3 style="margin:18px 0 0;color:#12315c;font-size:16px;">${OWN_FLEET_ENTRY_PENDING_LABEL}</h3>
    ${entryPending.html}
    ${groups.other.length ? `<h3 style="margin:18px 0 0;color:#12315c;font-size:16px;">Other matching loads</h3>${other.html}` : ""}
  `;
  return {
    subject,
    text,
    html: mailShell({ title: "Light loads for CK trucks", intro, bodyHtml, appUrl: root, logoUrl: `${root}/brand/logo.png` }),
  };
}
