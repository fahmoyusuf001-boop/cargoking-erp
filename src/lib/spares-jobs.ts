import { spareIsOutsideTruck } from "@/lib/spares";

export const JOB_CARD_CLERK_ROLE = "JOB_CARD_CLERK";
export const JOB_CARD_CLERK_LABEL = "Job card clerk";
export const SPARE_JOB_OVERDUE_DAYS = 3;
export const SPARE_JOB_ODOMETER_JUMP_KM = 5000;
export const SPARE_SIGNED_ON_PAPER = "Signed on paper";

export const SPARE_JOB_SIGNATURES = [
  { role: "DRIVER_HANDOVER", label: "Driver hand-over", step: 2 },
  { role: "MECHANIC", label: "Mechanic", step: 5 },
  { role: "SUPERVISOR", label: "Supervisor", step: 5 },
  { role: "SPARES_MANAGER", label: "AYG Spares Manager", step: 6 },
  { role: "DRIVER_COLLECTION", label: "Driver collection", step: 7 },
] as const;

export type SpareJobSignatureRole = (typeof SPARE_JOB_SIGNATURES)[number]["role"];

export const SPARE_JOB_STEPS = [
  { step: 1, title: "Truck in", actor: "Job card clerk" },
  { step: 2, title: "Driver signs", actor: "Driver, on this phone" },
  { step: 3, title: "Mechanic findings and work", actor: "Job card clerk, with the mechanic" },
  { step: 4, title: "Parts", actor: "Store clerk, then Spares manager" },
  { step: 5, title: "Mechanic and supervisor sign", actor: "Mechanic and garage supervisor, on this phone" },
  { step: 6, title: "Ali approves and signs", actor: "Spares manager" },
  { step: 7, title: "Driver collects and signs", actor: "Driver, on this phone" },
  { step: 8, title: "Closed", actor: "Spares manager" },
] as const;

export function spareJobCardNumber(year: number, seq: number): string {
  return `JC-${year}-${String(Math.max(1, Math.round(seq))).padStart(4, "0")}`;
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
  signatures: { role: string; paper?: boolean; paperConfirmed?: boolean }[];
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
  if (input.status === "CLOSED") return 8;
  if (!signed(input, "DRIVER_HANDOVER")) return 2;
  if (!(input.findings || "").trim() || !(input.workDone || "").trim()) return 3;
  const live = input.lines.filter((line) => line.status !== "REJECTED");
  const partsFinished = Boolean(input.noPartsNeeded || input.partsDone);
  if (!partsFinished) return 4;
  if (live.some((line) => !spareOldPartReady(line) && !(line.noOldPart && (line.noOldPartReason || "").trim()))) return 4;
  if (!signed(input, "MECHANIC") || !signed(input, "SUPERVISOR")) return 5;
  if (live.some((line) => line.status === "PENDING" || !spareOldPartReady(line))) return 6;
  if (!signed(input, "SPARES_MANAGER")) return 6;
  if (!signed(input, "DRIVER_COLLECTION") || !input.timeOut) return 7;
  if ((input.inspectionReport || "").trim().length < 20) return 7;
  return 7;
}

export function spareJobNextLine(step: number): string {
  if (step <= 1) return "Next: Driver signs";
  if (step === 2) return "Next: Mechanic findings and work";
  if (step === 3) return "Next: Parts";
  if (step === 4) return "Next: Mechanic and supervisor sign";
  if (step === 5) return "Next: Ali approves and signs";
  if (step === 6) return "Next: Driver collects and signs";
  if (step === 7) return "Next: Spares manager closes the job card";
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
  if (input.step === 6) return true;
  return input.step === 7 && Boolean(input.driverCollected);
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
