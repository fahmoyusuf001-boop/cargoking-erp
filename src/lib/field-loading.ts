import { clockTime, daysBetween, isoDate, nairobiToday } from "@/lib/dates";
import { clientLabel } from "@/lib/office";
import { compactCode } from "@/lib/module-search";
import { shippingLineLabel } from "@/lib/shipping-due";
import { normalizeTruckPlate, twoNameIssue } from "@/lib/truck-registry";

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

/** Last three digits of a BL, keeping leading zeros. A shorter BL keeps every digit it has. */
export function blLastDigits(blNumber: string | null | undefined, count = 3): string {
  const digits = displayBlNumber(blNumber).replace(/\D+/g, "");
  if (!digits) return "";
  return digits.slice(-count);
}

/** Gate pass Consignee cell: stored name plus the BL suffix. Stored consignee data is unchanged. */
export function gatePassConsigneeLabel(consignee: string | null | undefined, blNumber: string | null | undefined): string {
  const name = fieldConsigneeName(consignee);
  const suffix = blLastDigits(blNumber);
  return suffix ? `${name} ${suffix}` : name;
}

/** Driver phone already stored on the truck's Driver record. A blank number shows a dash. */
export function driverPhoneDisplay(phone: string | null | undefined): string {
  const cleaned = (phone || "").trim();
  return cleaned || "—";
}

/** Line phone wins so an Admin can add a number for this load without changing other shipments. */
export function fieldDriverPhone(linePhone: string | null | undefined, fleetPhone: string | null | undefined): string {
  return driverPhoneDisplay((linePhone || "").trim() || fleetPhone);
}

export function driverTelHref(phone: string | null | undefined): string | null {
  const cleaned = (phone || "").trim();
  if (!cleaned || cleaned === "—") return null;
  const dial = cleaned.replace(/[^\d+]/g, "");
  return dial ? `tel:${dial}` : null;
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

/** Containers ticked on the form. Only numbers already stored on the BL are accepted. */
export function pickedContainers(fields: Record<string, string>): string[] {
  const indexes = Object.keys(fields).filter((key) => /^container_\d+$/.test(key)).map((key) => key.slice("container_".length));
  return indexes.filter((index) => fields[`load_${index}`] === "yes").map((index) => (fields[`container_${index}`] || "").trim()).filter(Boolean);
}

export function containerSelectionIssue(recorded: string[], picked: string[]): string | null {
  if (!recorded.length) return null;
  if (!picked.length) return "Tick at least one container from this BL";
  const known = new Set(recorded.map((number) => number.replace(/\s+/g, "").toUpperCase()));
  const unknown = picked.filter((number) => !known.has(number.replace(/\s+/g, "").toUpperCase()));
  if (unknown.length) return "Containers must be the ones already on this BL";
  return null;
}

export function alreadyLoadedIssue(picked: string[], loaded: string[]): string | null {
  const done = new Set(loaded.map((number) => number.replace(/\s+/g, "").toUpperCase()));
  const again = picked.filter((number) => done.has(number.replace(/\s+/g, "").toUpperCase()));
  if (again.length) return `Already loaded: ${again.join(", ")}`;
  return null;
}

export function unregisteredTruckIssue(plate: string, truckId: string | null, owner: string, _phone?: string): string | null {
  if (!plate.trim() || truckId) return null;
  if (!owner.trim()) return "Truck owner is required";
  return twoNameIssue(owner, { required: true });
}

/** A registered choice is accepted only when the plate is an actual fleet truck. Free text is rejected. */
export function registeredTruckId(input: { plate: string; truckId: string }, fleet: { id: string; plate: string }[]): string | null {
  const wanted = (input.truckId || "").trim();
  if (wanted) {
    const truck = fleet.find((item) => item.id === wanted);
    if (!truck) return null;
    if (input.plate.trim() && plateKey(truck.plate) !== plateKey(input.plate)) return null;
    return truck.id;
  }
  return matchListedTruck(input.plate, fleet);
}

export const OTHER_TRUCK_PLATE_MESSAGE = "Enter a Kenya plate of 7 characters: 4 letters and 3 digits, for example KDT 071R.";

/** Seven characters after spaces are removed: exactly 4 letters and 3 digits, in any order. */
export function otherTruckPlateIssue(value: string): string | null {
  const compact = normalizeTruckPlate(value);
  if (!compact) return null;
  const letters = compact.replace(/[^A-Z]/g, "").length;
  if (!/^[A-Z0-9]{7}$/.test(compact) || letters !== 4) return OTHER_TRUCK_PLATE_MESSAGE;
  return null;
}

/** Standard plates are stored as `KDT 071R`. Any other valid arrangement is stored in uppercase with no added space. */
export function normalizeOtherTruckPlate(value: string): string {
  const compact = normalizeTruckPlate(value);
  if (/^[A-Z]{3}[0-9]{3}[A-Z]$/.test(compact)) return `${compact.slice(0, 3)} ${compact.slice(3)}`;
  return compact;
}

export function truckChoiceIssue(input: { mode: string; plate: string; truckId: string; owner: string }, fleet: { id: string; plate: string }[]): string | null {
  if (input.mode === "other") {
    if (!input.plate.trim()) return "Truck plate is required";
    const format = otherTruckPlateIssue(input.plate);
    if (format) return format;
    if (!input.owner.trim()) return "Truck owner is required";
    if (matchListedTruck(input.plate, fleet)) return "This plate is already a registered truck. Choose Registered truck.";
    const names = twoNameIssue(input.owner, { required: true });
    if (names) return names;
    return null;
  }
  if (!registeredTruckId(input, fleet)) return "Choose a registered truck. A plate that is not on the fleet list is not accepted here.";
  return null;
}

/** Other truck is explicit, or an older row that saved an owner and no fleet truck. */
export function isOtherTruck(line: { source?: string | null; truckId?: string | null; ownerName?: string | null }): boolean {
  if ((line.source || "") === "OTHER") return true;
  if ((line.source || "") === "REGISTERED") return false;
  return !line.truckId && Boolean((line.ownerName || "").trim());
}

export function truckRecordText(line: { plate?: string | null; source?: string | null; truckId?: string | null; ownerName?: string | null }): string {
  const plate = (line.plate || "").trim();
  if (!isOtherTruck(line)) return plate;
  const owner = (line.ownerName || "").trim();
  return [plate, owner ? `Other truck · ${owner}` : "Other truck"].filter(Boolean).join(" · ");
}

/** A BL with no container records is one load. Otherwise every recorded container must be confirmed. A legacy confirmation with no container lines counts as the whole BL. */
export function loadCovered(recorded: string[], loadings: { legacy: boolean; containers: string[] }[]): boolean {
  if (!loadings.length) return false;
  if (!recorded.length) return true;
  if (loadings.some((loading) => loading.legacy)) return true;
  const done = new Set(loadings.flatMap((loading) => loading.containers).map((number) => number.replace(/\s+/g, "").toUpperCase()));
  return recorded.every((number) => done.has(number.replace(/\s+/g, "").toUpperCase()));
}

export function plateKey(value: string | null | undefined): string {
  return normalizeTruckPlate(value);
}

/** A typed plate keeps the fleet truck id only when it matches a saved truck. */
export function matchListedTruck(plate: string, trucks: { id: string; plate: string }[]): string | null {
  const key = plateKey(plate);
  if (!key) return null;
  return trucks.find((truck) => plateKey(truck.plate) === key)?.id || null;
}

export type FieldTripSide = { container: string; plate: string; loadingDate: string };

/** Compare a field load with trips on the same BL. Null means they agree, or the field line has nothing to compare. */
export function fieldTripMismatch(field: FieldTripSide, trips: FieldTripSide[]): string | null {
  const box = (field.container || "").replace(/\s+/g, "").toUpperCase();
  const sameBox = box ? trips.filter((trip) => (trip.container || "").replace(/\s+/g, "").toUpperCase() === box) : [];
  if (!sameBox.length) {
    if (!trips.length) return `No transport trip for container ${field.container || "—"}.`;
    const other = trips[0];
    return `Field: container ${field.container || "—"} vs Transport: container ${other.container || "—"}.`;
  }
  const target = (field.loadingDate || "").slice(0, 10);
  const trip = [...sameBox].sort((left, right) => Number((right.loadingDate || "").slice(0, 10) === target) - Number((left.loadingDate || "").slice(0, 10) === target))[0];
  const fieldBits: string[] = [];
  const tripBits: string[] = [];
  if (plateKey(field.plate) && plateKey(trip.plate) && plateKey(field.plate) !== plateKey(trip.plate)) {
    fieldBits.push(`truck ${field.plate}`);
    tripBits.push(`truck ${trip.plate}`);
  }
  const tripDay = (trip.loadingDate || "").slice(0, 10);
  if (target && tripDay && target !== tripDay) {
    fieldBits.push(`date ${target}`);
    tripBits.push(`date ${tripDay}`);
  }
  if (!fieldBits.length) return null;
  return `Field: ${fieldBits.join(", ")} vs Transport: ${tripBits.join(", ")}.`;
}

export type FieldLoadingTab = "awaiting" | "pending" | "gateout" | "delivered";

/** Opening Field Loading with no tab shows what is ready to load. An explicit tab still wins. */
export function fieldLoadingTab(value: string | null | undefined): FieldLoadingTab {
  if (value === "awaiting" || value === "delivered" || value === "pending" || value === "gateout") return value;
  return "pending";
}

export function containerKey(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, "").toUpperCase();
}

export type FieldLoadPack = {
  legacy: boolean;
  containers: string[];
  gatedOut: boolean;
  gatedContainers: string[];
};

/** A saved loading, split into planned containers and those already confirmed out of the gate. */
export function fieldLoadPack(loading: {
  gateOutAt?: Date | string | null;
  lines: { containerNumber: string; gateOutAt?: Date | string | null }[];
}): FieldLoadPack {
  const gatedOut = Boolean(loading.gateOutAt);
  return {
    legacy: loading.lines.length === 0,
    containers: loading.lines.map((line) => line.containerNumber),
    gatedOut,
    gatedContainers: loading.lines.filter((line) => Boolean(line.gateOutAt) || gatedOut).map((line) => line.containerNumber),
  };
}

/** Every recorded container is on a loading plan, whether or not Gate Out has been confirmed. */
export function plannedCovered(recorded: string[], packs: FieldLoadPack[]): boolean {
  return loadCovered(recorded, packs.map((pack) => ({ legacy: pack.legacy, containers: pack.containers })));
}

/** Every recorded container has Gate Out. A BL with no containers is delivered when its load is gated out. */
export function deliveredCovered(recorded: string[], packs: FieldLoadPack[]): boolean {
  if (!packs.length) return false;
  if (!recorded.length) return packs.some((pack) => pack.gatedOut);
  if (packs.some((pack) => pack.legacy && pack.gatedOut)) return true;
  const done = new Set(packs.flatMap((pack) => pack.gatedContainers).map(containerKey));
  return recorded.every((number) => done.has(containerKey(number)));
}

/** Containers that are not yet on a loading plan. */
export function openContainerNumbers(recorded: string[], packs: FieldLoadPack[]): string[] {
  if (packs.some((pack) => pack.legacy)) return [];
  const planned = new Set(packs.flatMap((pack) => pack.containers).map(containerKey));
  return recorded.filter((number) => !planned.has(containerKey(number)));
}

export function gatePassReference(day: string, seq: number): string {
  return `CGP-${day.replace(/-/g, "")}-${String(seq).padStart(3, "0")}`;
}

export type GatePassFileNameLine = {
  consignee?: string | null;
  blNumber?: string | null;
  container?: string | null;
  truck?: string | null;
};

const GATE_PASS_FILE_NAME_MAX = 120;

function gatePassFallbackFileName(reference: string): string {
  const ref = (reference || "").trim();
  return ref ? `CARGOKING DELIVERY GATE PASS ${ref}.pdf` : "CARGOKING DELIVERY GATE PASS.pdf";
}

function gatePassSafeText(value: string): string {
  return value.toUpperCase().replace(/[\/\\:*?"<>|]/g, "").replace(/\s+/g, " ").trim();
}

function gatePassConsigneeFirstWord(consignee: string | null | undefined): string {
  const name = fieldConsigneeName(consignee);
  if (!name || name === "—") return "";
  return gatePassSafeText(name).split(" ")[0] || "";
}

function gatePassPlateToken(plate: string | null | undefined): string {
  const cleaned = gatePassSafeText(plate || "").replace(/\s+/g, "");
  return !cleaned || cleaned === "—" ? "" : cleaned;
}

function gatePassContainerToken(container: string | null | undefined): string {
  const cleaned = gatePassSafeText(container || "").replace(/\s+/g, "");
  return cleaned || "LOOSE";
}

function gatePassShareKey(line: GatePassFileNameLine): string {
  return `${gatePassConsigneeFirstWord(line.consignee)}|${blLastDigits(line.blNumber)}`;
}

function gatePassSharePart(line: GatePassFileNameLine): string {
  const plate = gatePassPlateToken(line.truck);
  return plate ? `${gatePassContainerToken(line.container)} - ${plate}` : "";
}

function fitGatePassShareStem(prefix: string, parts: string[]): string {
  if (!parts.length) return "";
  let included = 1;
  let stem = `${prefix} ${parts[0]}`;
  for (let index = 1; index < parts.length; index += 1) {
    const next = `${stem}, ${parts[index]}`;
    const omitted = parts.length - (index + 1);
    const candidate = omitted ? `${next} +${omitted} more` : next;
    if (candidate.length > GATE_PASS_FILE_NAME_MAX) break;
    stem = next;
    included += 1;
  }
  const omitted = parts.length - included;
  if (!omitted) return stem.length <= GATE_PASS_FILE_NAME_MAX ? stem : stem.slice(0, GATE_PASS_FILE_NAME_MAX).trim();
  let fitted = `${stem} +${omitted} more`;
  while (fitted.length > GATE_PASS_FILE_NAME_MAX && included > 1) {
    included -= 1;
    stem = `${prefix} ${parts.slice(0, included).join(", ")}`;
    fitted = `${stem} +${parts.length - included} more`;
  }
  return fitted.length <= GATE_PASS_FILE_NAME_MAX ? fitted : fitted.slice(0, GATE_PASS_FILE_NAME_MAX).trim();
}

/** Shared/download name: NAVAL 032 CSNU2488260 - KDW217W. Empty when required fields are missing. */
export function gatePassShareStem(lines: GatePassFileNameLine[] | null | undefined): string {
  const rows = lines || [];
  if (!rows.length) return "";
  const first = rows[0];
  const firstWord = gatePassConsigneeFirstWord(first.consignee);
  const digits = blLastDigits(first.blNumber);
  const firstPart = gatePassSharePart(first);
  if (!firstWord || !digits || !firstPart) return "";
  const prefix = `${firstWord} ${digits}`;
  const same = rows.every((line) => gatePassShareKey(line) === gatePassShareKey(first));
  if (!same) {
    const extra = rows.length - 1;
    return fitGatePassShareStem(prefix, extra ? [`${firstPart} +${extra} more`] : [firstPart]);
  }
  const parts = rows.map(gatePassSharePart).filter(Boolean);
  return fitGatePassShareStem(prefix, parts.length ? parts : [firstPart]);
}

/** Download, share and PDF title. Falls back to the slip title when consignee, BL digits or plate are missing. */
export function gatePassFileName(reference: string, lines?: GatePassFileNameLine[] | null): string {
  const stem = gatePassShareStem(lines);
  return stem ? `${stem}.pdf` : gatePassFallbackFileName(reference);
}

export function gatePassHref(id: string, download = false): string {
  const params = new URLSearchParams({ id });
  if (download) params.set("download", "1");
  return `/api/field-loading/gate-pass?${params.toString()}`;
}

/** Yard tabs stay short. The printed slip uses the full FOCUS CFS name. */
export function gatePassLocationLabel(place: { key: string; label: string }): string {
  if (place.key === "foc") return "FOCUS CFS";
  if (place.key === "unassigned") return "Unassigned";
  return place.label;
}

export const FIELD_YARDS = [
  { key: "port", label: "PORT / CNT" },
  { key: "mct", label: "MCT" },
  { key: "foc", label: "FOC" },
  { key: "aut", label: "AUT" },
  { key: "icd", label: "ICD" },
] as const;

export const UNASSIGNED_YARD = "unassigned";

function yardCompact(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

/** Group the spellings used on entry registration and on the file into one yard. */
export function normalizeFieldYard(value: string | null | undefined): { key: string; label: string } {
  const text = (value || "").trim();
  const key = yardCompact(text);
  if (!key) return { key: UNASSIGNED_YARD, label: "Unassigned" };
  if (["CNT", "PORT", "CNTPORT", "PORTCNT", "CNTPORTCLEARANCE", "PORTCNTCLEARANCE", "PORTCLEARANCE", "CNTCLEARANCE"].includes(key)) {
    return { key: "port", label: "PORT / CNT" };
  }
  if (key === "MCT") return { key: "mct", label: "MCT" };
  if (key === "FOC" || key === "FOCUS") return { key: "foc", label: "FOC" };
  if (key === "AUT") return { key: "aut", label: "AUT" };
  if (key === "ICD") return { key: "icd", label: "ICD" };
  return { key: `other:${key}`, label: text };
}

/**
 * A registered entry's station wins. Otherwise the file's station of clearance,
 * then the CFS/port text when that station is blank.
 */
export function fieldClearancePlace(input: {
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  entryStation?: string | null;
  clearanceStation?: string | null;
  clearanceStationOther?: string | null;
  cfsOrPort?: string | null;
}): { key: string; label: string } {
  const registered = entryRegistered(input);
  const entry = registered ? (input.entryStation || "").trim() : "";
  if (entry) return normalizeFieldYard(entry);
  const station = (input.clearanceStation || "").trim();
  if (station === "OTHER") return normalizeFieldYard(input.clearanceStationOther);
  if (station) return normalizeFieldYard(station);
  return normalizeFieldYard(input.cfsOrPort);
}

export function fieldYardTabs(rows: { locationKey: string; location: string }[]): { key: string; label: string; count: number }[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const row of rows) {
    const current = counts.get(row.locationKey) ?? { label: row.location, count: 0 };
    current.count += 1;
    current.label = row.location || current.label;
    counts.set(row.locationKey, current);
  }
  const extras = [...counts.entries()]
    .filter(([key]) => key !== UNASSIGNED_YARD && !FIELD_YARDS.some((yard) => yard.key === key))
    .map(([key, value]) => ({ key, label: value.label, count: value.count }))
    .sort((left, right) => left.label.localeCompare(right.label));
  return [
    { key: "all", label: "All", count: rows.length },
    ...FIELD_YARDS.map((yard) => ({ key: yard.key, label: yard.label, count: counts.get(yard.key)?.count ?? 0 })),
    ...extras,
    { key: UNASSIGNED_YARD, label: "Unassigned", count: counts.get(UNASSIGNED_YARD)?.count ?? 0 },
  ];
}

export function fieldYardMatches(row: { locationKey: string }, yard: string | null | undefined): boolean {
  const key = (yard || "").trim();
  if (!key || key === "all") return true;
  return row.locationKey === key;
}

export function fieldPdfTitle(tabLabel: string, yardLabel: string | null | undefined): string {
  const yard = (yardLabel || "").trim();
  if (!yard || yard === "All") return `Field Loading — ${tabLabel}`;
  return `Field Loading — ${tabLabel} · ${yard}`;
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
  location?: string;
  destination?: string;
  followUps: { chasedByName: string; note: string }[];
}, q: string, client: string): boolean {
  if (client && row.client !== client) return false;
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [row.blNumber, row.client, row.consignee, row.entryNumber, row.containerText, row.shippingLine, row.loadedByName, row.trucks, row.confirmedByName, row.notes, row.location || "", row.destination || "", ...row.followUps.map((item) => `${item.chasedByName} ${item.note}`)].join(" ").toLowerCase();
  if (query.split(/\s+/).filter(Boolean).every((part) => hay.includes(part))) return true;
  const compact = compactCode(q);
  if (compact.length < 3) return false;
  return [row.blNumber, row.entryNumber, row.containerText].some((value) => compactCode(value).includes(compact));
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

/** Field Loading shows tonnes, rounded to 1 decimal, with a trailing .0 removed. */
export function containerWeightLabel(number: string, weightKg?: number | string | null): string {
  const kg = Number(weightKg);
  if (!Number.isFinite(kg) || kg <= 0) return number;
  const tonnes = Math.round((kg / 1000) * 10) / 10;
  const text = Number.isInteger(tonnes) ? String(tonnes) : tonnes.toFixed(1);
  return `${number}(W-${text}t)`;
}

export function containerSummary(numbers: Array<string | { number: string; weightKg?: number | string | null }>): string {
  const clean = numbers.map((item) => {
    if (typeof item === "string") return item.trim();
    return containerWeightLabel(item.number.trim(), item.weightKg);
  }).filter(Boolean);
  if (!clean.length) return "0";
  return `${clean.length} · ${clean.join(", ")}`;
}

/** Split `PCIU9887670(W-26.8t)` so the weight tag can be drawn on its own. */
export function splitContainerWeightLabel(label: string): { number: string; weight: string | null } {
  const match = /^(.*?)(\(W-\d+(?:\.\d)?t\))$/.exec(label.trim());
  if (!match || !match[1]) return { number: label, weight: null };
  return { number: match[1], weight: match[2] };
}

export function containerSummaryParts(text: string): { prefix: string; items: { number: string; weight: string | null }[] } | null {
  const match = /^(\d+) · (.+)$/.exec(text.trim());
  if (!match) return null;
  return {
    prefix: `${match[1]} · `,
    items: match[2].split(", ").map((item) => splitContainerWeightLabel(item)),
  };
}
