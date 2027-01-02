import { spareIsOutsideTruck } from "@/lib/spares";

export const JOB_CARD_CLERK_ROLE = "JOB_CARD_CLERK";
export const JOB_CARD_CLERK_LABEL = "Job card clerk";
export const SPARE_JOB_OVERDUE_DAYS = 3;
export const SPARE_JOB_ODOMETER_JUMP_KM = 5000;
export const SPARE_SIGNED_ON_PAPER = "Signed on paper";

export const SPARE_JOB_SIGNATURES = [
  { role: "DRIVER_HANDOVER", label: "Driver", step: 3 },
  { role: "MECHANIC", label: "Mechanic", step: 3 },
  { role: "SUPERVISOR", label: "Supervisor or assistant", step: 3 },
  { role: "SPARES_MANAGER", label: "Ali", step: 3 },
] as const;

export type SpareJobSignatureRole = (typeof SPARE_JOB_SIGNATURES)[number]["role"];

export const SPARE_JOB_STEPS = [
  { step: 1, title: "Truck and work", actor: "Job card clerk" },
  { step: 2, title: "Work and parts", actor: "Job card clerk and store clerk" },
  { step: 3, title: "Signatures", actor: "Driver, mechanic, supervisor or assistant, and Ali" },
  { step: 4, title: "Finish job", actor: "Job card clerk or supervisor" },
  { step: 5, title: "Closed", actor: "Job card clerk or supervisor" },
] as const;

export const SPARE_JOB_STEP_COUNT = 4;

export function spareJobCardNumber(year: number, seq: number): string {
  return `JC-${year}-${String(Math.max(1, Math.round(seq))).padStart(4, "0")}`;
}

/** Drop a stray J if a job card number was ever written as JC-J2027-0001. */
export function spareCleanJobCardNumber(number: string): string {
  return (number || "").trim().replace(/^JC-J(?=\d{4}-)/i, "JC-");
}

/** DD-MM-YYYY in East Africa Time. */
export function spareEatFileDay(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("day")}-${part("month")}-${part("year")}`;
}

function spareFilePlate(plate: string): string {
  return (plate || "").trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ") || "TRUCK";
}

/** Share, print and download name: KDT071R 01-01-2027 JC-2027-0001.pdf */
export function spareJobCardPdfFileName(input: { plate: string; openedAt: Date | string; number: string; blank?: boolean }): string {
  const number = spareCleanJobCardNumber(input.number);
  return `${spareFilePlate(input.plate)} ${spareEatFileDay(input.openedAt)} ${number}${input.blank ? " blank" : ""}.pdf`;
}

export function spareInspectionPdfFileName(input: { plate: string; inspectedAt: Date | string }): string {
  return `${spareFilePlate(input.plate)} ${spareEatFileDay(input.inspectedAt)} Inspection.pdf`;
}

export function spareAntiTheftPdfFileName(day: Date | string = new Date()): string {
  return `Anti-theft ${spareEatFileDay(day)}.pdf`;
}

export function spareJobPdfParts<T extends { status?: string }>(lines: T[]): { billed: T[]; rejected: T[] } {
  return {
    billed: lines.filter((line) => line.status === "APPROVED"),
    rejected: lines.filter((line) => line.status === "REJECTED"),
  };
}

export function spareJobPdfTotal(lines: { status?: string; qty: number; unitPriceKes: number }[]): number {
  return spareJobPdfParts(lines).billed.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
}

export function spareJobNeedsCard(input: { typedPlate?: boolean; ownerName?: string | null }): boolean {
  return !spareIsOutsideTruck(input);
}

export const SPARE_CK_NEXUS_USE_JOB_CARD = "Cargoking/Nexus trucks: request parts on the job card.";

export function spareJobCardBillToOwner(ownerName: string | null | undefined): string {
  return (ownerName || "").trim();
}

export function spareJobPartRequestNote(input: { qty: number; sellPriceKes: number | null | undefined }): string | null {
  if (Math.round(Number(input.qty) || 0) <= 0) return "Out of stock, receive it first";
  if (!Number(input.sellPriceKes)) return "No selling price yet, the manager must set a price";
  return null;
}

export const SPARE_JOB_PART_ALREADY_PENDING = "This part is already requested and waiting for approval.";

export type SpareJobPartLine = {
  id?: string;
  partId?: string;
  status?: string;
  oldPartReturned?: boolean;
  oldPartQty?: number;
  noOldPart?: boolean;
  noOldPartReason?: string | null;
  noOldPartApproved?: boolean;
};

export function spareJobOldPartRecorded(line: SpareJobPartLine): boolean {
  if (line.oldPartReturned) return true;
  return Boolean(line.noOldPart && (line.noOldPartReason || "").trim());
}

export function spareJobOldPartStatus(line: SpareJobPartLine): string {
  if (line.oldPartReturned) return "Old part recorded ✓";
  if (line.noOldPart && (line.noOldPartReason || "").trim()) {
    return line.noOldPartApproved ? "No old part approved" : `No old part: ${line.noOldPartReason}`;
  }
  return "Old part not recorded yet";
}

export function spareJobCardOldPartLabel(line: SpareJobPartLine): "recorded ✓" | "No old part pending" | "missing" {
  if (line.oldPartReturned) return "recorded ✓";
  if (line.noOldPart && (line.noOldPartReason || "").trim() && !line.noOldPartApproved) return "No old part pending";
  if (line.noOldPart && line.noOldPartApproved) return "recorded ✓";
  return "missing";
}

export function spareJobCardRequestStatus(input: { status: string; handedOver?: boolean }): "Waiting approval" | "Approved, ready to hand over" | "Handed over" {
  if (input.handedOver) return "Handed over";
  if (input.status === "APPROVED") return "Approved, ready to hand over";
  return "Waiting approval";
}

export function spareJobCardReadyToHandOver(input: { status: string; handedOverAt?: Date | string | null }): boolean {
  return input.status === "APPROVED" && !input.handedOverAt;
}

export function spareAlreadyRequestedOnJobCard(jobCardNo: string): string {
  return `Already requested on ${jobCardNo}`;
}

export function spareJobPendingPartLine<T extends SpareJobPartLine>(lines: T[], partId: string): T | null {
  const id = (partId || "").trim();
  if (!id) return null;
  return lines.find((line) => line.status === "PENDING" && line.partId === id) || null;
}

/** Prefer a pending line that already has the old part recorded over a later empty duplicate. */
export function spareJobOldPartWaitingLine<T extends SpareJobPartLine>(lines: T[]): T | null {
  const live = lines.filter((line) => line.status !== "REJECTED");
  return live.find((line) => {
    if (spareJobOldPartRecorded(line)) return false;
    const recordedSibling = live.some((other) => other !== line && other.partId && other.partId === line.partId && other.status === "PENDING" && spareJobOldPartRecorded(other));
    return !recordedSibling;
  }) || null;
}

export function spareJobOdometerIssue(odometerKm: number, lastKm: number | null): string | null {
  const km = Math.round(Number(odometerKm) || 0);
  if (km <= 0) return "Enter the odometer km";
  if (lastKm != null && km < lastKm) return `Odometer must be at least ${lastKm.toLocaleString("en-KE")} km, the last reading for this truck.`;
  return null;
}

export const SPARE_JOB_INSPECTION_GUIDE = "Please highlight the condition of the vehicle and what is to be checked on next visit.";
/** Flip to true, or set SPARE_REQUIRE_LAST_SERVICE_MILEAGE=1, when last service km must be filled. */
export const SPARE_REQUIRE_LAST_SERVICE_MILEAGE = false;

export function spareRequireLastServiceMileage(flag = SPARE_REQUIRE_LAST_SERVICE_MILEAGE, env = process.env.SPARE_REQUIRE_LAST_SERVICE_MILEAGE): boolean {
  return flag || env === "1";
}
export const SPARE_JOB_OIL_CHANGE_WORK = "Oil Change";

export function spareJobInspectionIssue(report: string): string | null {
  const text = (report || "").trim();
  if (text.length < 20) return "Write the inspection report, at least 20 characters";
  return null;
}

export function spareJobEngineHoursIssue(hours: number | null, lastHours: number | null): string | null {
  if (hours == null) return null;
  if (!Number.isFinite(hours) || hours < 0) return "Enter engine hours, or leave them blank";
  if (lastHours != null && hours < lastHours) return `Engine hours must be at least ${lastHours.toLocaleString("en-KE")}, the last reading for this truck.`;
  return null;
}

export function spareServiceDateIssue(value: string, today: string): string | null {
  const date = (value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Enter when the last service was done";
  if (today && date > today) return "Last service date cannot be in the future";
  return null;
}

export function spareServiceSince(input: {
  currentKm: number;
  lastServiceKm: number | null;
  lastServiceDate: string;
  today: string;
}): { km: number | null; days: number | null } {
  const km = input.lastServiceKm != null && input.currentKm >= input.lastServiceKm
    ? input.currentKm - input.lastServiceKm
    : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.lastServiceDate) || !/^\d{4}-\d{2}-\d{2}$/.test(input.today)) {
    return { km, days: null };
  }
  const days = Math.round((Date.parse(`${input.today}T00:00:00Z`) - Date.parse(`${input.lastServiceDate}T00:00:00Z`)) / 86400000);
  return { km, days: days >= 0 ? days : null };
}

export function spareServiceFormIssue(input: {
  lastServiceDate: string;
  lastServiceKm: number | null;
  currentKm: number;
  lastRecordedKm: number | null;
  today: string;
}): string | null {
  const dateIssue = spareServiceDateIssue(input.lastServiceDate, input.today);
  if (dateIssue) return dateIssue;
  const odo = spareJobOdometerIssue(input.currentKm, input.lastRecordedKm);
  if (odo) return odo;
  if (input.lastServiceKm != null && input.currentKm < input.lastServiceKm) {
    return `Current odometer must be at least ${input.lastServiceKm.toLocaleString("en-KE")} km, the last service reading.`;
  }
  return null;
}

export function spareJobFinishIssue(input: {
  report: string;
  serviceDue: boolean | null;
  confirmedBy: string;
  serviceJobCardId: string | null;
  odometerKm: number | null;
  lastKm: number | null;
  lastServiceDate?: string;
  lastServiceKm?: number | null;
  today?: string;
}): string | null {
  const reportIssue = spareJobInspectionIssue(input.report);
  if (reportIssue) return reportIssue;
  if (input.serviceDue == null) return "Choose whether service is due";
  if (input.serviceDue) {
    const odo = spareJobOdometerIssue(input.odometerKm || 0, input.lastKm);
    if (odo) return odo;
    const dateIssue = spareServiceDateIssue(input.lastServiceDate || "", input.today || "");
    if (dateIssue) return dateIssue;
    if (!input.serviceJobCardId) return "Open the Oil Change job card before finishing";
    return null;
  }
  const dateIssue = spareServiceDateIssue(input.lastServiceDate || "", input.today || "");
  if (dateIssue) return dateIssue;
  if (spareRequireLastServiceMileage() && !(input.lastServiceKm && input.lastServiceKm > 0)) {
    return "Enter the mileage reading at that service";
  }
  if (!(input.confirmedBy || "").trim()) return "Enter who confirmed that service is not due";
  return null;
}

export function spareLastServiceLine(input: { date: string; daysAgo: number; km: number | null }): string {
  const km = input.km != null && input.km > 0 ? `, ${input.km.toLocaleString("en-KE")} km` : "";
  const days = input.daysAgo === 1 ? "1 day ago" : `${input.daysAgo} days ago`;
  return `Last service: ${input.date} (${days})${km}`;
}

export function spareJobServiceRaisedLabel(number: string): string {
  return `Service raised: ${number}`;
}

export const SPARE_SERVICE_OVERDUE_MS = 24 * 60 * 60 * 1000;

export function spareServiceOverdue(openedAt: Date | string, status: string, now = new Date()): boolean {
  if (status !== "OPEN") return false;
  return now.getTime() - new Date(openedAt).getTime() >= SPARE_SERVICE_OVERDUE_MS;
}

export function spareJobOdometerJumpWarn(odometerKm: number, lastKm: number | null): boolean {
  if (lastKm == null) return false;
  return Math.round(odometerKm) - lastKm > SPARE_JOB_ODOMETER_JUMP_KM;
}

export function spareIsConsumablePart(code: string, categoryPrefix?: string | null): boolean {
  const prefix = (categoryPrefix || code.split("-")[0] || "").trim().toUpperCase();
  return prefix === "LUB" || prefix === "CON";
}

export function spareOldPartReady(line: {
  oldPartReturned?: boolean;
  oldPartQty?: number;
  noOldPart?: boolean;
  noOldPartReason?: string | null;
  noOldPartApproved?: boolean;
}): boolean {
  if (line.oldPartReturned && Math.round(Number(line.oldPartQty) || 0) > 0) return true;
  return Boolean(line.noOldPart && (line.noOldPartReason || "").trim() && line.noOldPartApproved);
}

export function spareSignatureDone(sig: { paper?: boolean; paperConfirmed?: boolean } | null | undefined): boolean {
  if (!sig) return false;
  if (sig.paper) return Boolean(sig.paperConfirmed);
  return true;
}

export type SpareJobStepInput = {
  status: string;
  findings: string;
  workDone: string;
  noPartsNeeded: boolean;
  partsDone?: boolean;
  timeOut?: Date | string | null;
  inspectionReport?: string;
  signatures: { role: string; paper?: boolean; paperConfirmed?: boolean; signerName?: string }[];
  lines: {
    status: string;
    oldPartReturned?: boolean;
    oldPartQty?: number;
    noOldPart?: boolean;
    noOldPartReason?: string | null;
    noOldPartApproved?: boolean;
  }[];
};

function signed(input: SpareJobStepInput, role: string): boolean {
  return spareSignatureDone(input.signatures.find((row) => row.role === role));
}

export function spareJobCurrentStep(input: SpareJobStepInput): number {
  if (input.status === "CLOSED") return 5;
  const work = (input.workDone || input.findings || "").trim();
  const live = input.lines.filter((line) => line.status !== "REJECTED");
  const partsFinished = Boolean(input.noPartsNeeded || input.partsDone);
  if (!work || !partsFinished) return 2;
  if (live.some((line) => !spareOldPartReady(line) && !(line.noOldPart && (line.noOldPartReason || "").trim()))) return 2;
  if (!signed(input, "DRIVER_HANDOVER") || !signed(input, "MECHANIC") || !signed(input, "SUPERVISOR") || !signed(input, "SPARES_MANAGER")) return 3;
  if (live.some((line) => line.status === "PENDING" || !spareOldPartReady(line))) return 3;
  return 4;
}

/** Blank add-part row on a card that already has parts. Next should finish the parts step. */
export function spareJobBlankPartAdvances(lineCount: number, partId: string): boolean {
  return lineCount > 0 && !(partId || "").trim();
}

export function spareJobNextLine(step: number): string {
  if (step <= 1) return "Next: Work and parts";
  if (step === 2) return "Next: Signatures";
  if (step === 3) return "Next: Finish job";
  if (step === 4) return "Finish job";
  return "Closed";
}

export function spareJobActorLine(step: number): string {
  return SPARE_JOB_STEPS.find((row) => row.step === step)?.actor || "Job card clerk";
}

export const SPARE_JOB_LIST_TABS = [
  { id: "mine", label: "My open" },
  { id: "all", label: "All open" },
  { id: "ali", label: "Waiting for Ali" },
  { id: "closed", label: "Closed today" },
] as const;

export type SpareJobListTab = (typeof SPARE_JOB_LIST_TABS)[number]["id"];

export function spareJobListTab(value: string | null | undefined): SpareJobListTab {
  return SPARE_JOB_LIST_TABS.some((tab) => tab.id === value) ? (value as SpareJobListTab) : "mine";
}

export function spareJobOpenFor(openedAt: Date | string, now = new Date()): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(openedAt).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.max(1, Math.round(mins / 60));
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

export function spareJobWaitingForAli(input: {
  status: string;
  step: number;
  driverCollected?: boolean;
  paperWaiting?: boolean;
}): boolean {
  if (input.status !== "OPEN") return false;
  if (input.paperWaiting) return true;
  if (input.step === 3 || input.step === 4) return true;
  return false;
}

export function spareJobOverdue(openedAt: Date | string, status: string, now = new Date()): boolean {
  if (status === "CLOSED") return false;
  const opened = new Date(openedAt).getTime();
  return now.getTime() - opened > SPARE_JOB_OVERDUE_DAYS * 24 * 60 * 60 * 1000;
}

export function spareJobSameOpenerCloser(openedById: string | null | undefined, closedById: string | null | undefined): boolean {
  return Boolean(openedById && closedById && openedById === closedById);
}

export function sparePartsPerTenThousandKm(qty: number, kmDriven: number): number | null {
  if (kmDriven <= 0) return null;
  return Math.round((qty / kmDriven) * 10000 * 10) / 10;
}
