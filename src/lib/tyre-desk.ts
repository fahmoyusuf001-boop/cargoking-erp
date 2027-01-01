import { normalizeTyreSerial, tyreConditionOk, tyrePositionOk } from "@/lib/tyres";

export const TYRE_STATUSES = ["IN_STORE", "FITTED", "REMOVED", "RETREAD", "SCRAPPED", "MISSING"] as const;
export type TyreStatus = (typeof TYRE_STATUSES)[number];

export const TYRE_STATUS_LABEL: Record<TyreStatus, string> = {
  IN_STORE: "In store",
  FITTED: "Fitted",
  REMOVED: "Removed",
  RETREAD: "Sent for re-tread",
  SCRAPPED: "Scrapped",
  MISSING: "Missing",
};

export const TYRE_REMOVE_REASONS = [
  { key: "worn", label: "Worn out", status: "REMOVED" },
  { key: "burst", label: "Burst", status: "REMOVED" },
  { key: "rotated", label: "Rotated to another position", status: "REMOVED" },
  { key: "retread", label: "Sent for re-tread", status: "RETREAD" },
  { key: "sold", label: "Sold or scrapped", status: "SCRAPPED" },
  { key: "missing", label: "Missing", status: "MISSING" },
] as const;

export function tyreStatusLabel(status: string): string {
  return TYRE_STATUS_LABEL[status as TyreStatus] || status;
}

export function tyreRemoveReason(key: string) {
  return TYRE_REMOVE_REASONS.find((row) => row.key === key) || null;
}

export function tyreOdometerBackwards(odometerKm: number, lastKm: number | null): string | null {
  if (!Number.isFinite(odometerKm) || odometerKm <= 0) return "Enter the odometer";
  if (lastKm != null && odometerKm < lastKm) return `Odometer cannot go backwards. Last reading is ${lastKm.toLocaleString("en-KE")} km.`;
  return null;
}

export function tyreReceiveSerialIssue(qty: number, serials: string[]): string | null {
  if (qty <= 0) return null;
  const cleaned = serials.map((serial) => normalizeTyreSerial(serial)).filter(Boolean);
  if (cleaned.length !== qty) return "Enter one serial for each tyre. No serial, no stock.";
  if (new Set(cleaned).size !== cleaned.length) return "Each tyre serial must be unique";
  return null;
}

export function tyreFitIssue(input: { serial: string; position: string; status: string; positionTaken: boolean }): string | null {
  if (!normalizeTyreSerial(input.serial)) return "Choose an in-store serial";
  if (!tyrePositionOk(input.position)) return "Choose the position";
  if (input.status !== "IN_STORE" && input.status !== "REMOVED") return "That tyre is not in store";
  if (input.positionTaken) return "That position already has a tyre";
  return null;
}

export function tyreCheckMismatch(input: { expectedSerial: string; expectedKind: string; foundSerial: string; serialMatches: boolean; foundKind?: string }): boolean {
  const expected = normalizeTyreSerial(input.expectedSerial);
  const found = input.serialMatches ? expected : normalizeTyreSerial(input.foundSerial);
  if (!expected) return false;
  if (!found || found !== expected) return true;
  return input.expectedKind === "NEW" && (input.foundKind || input.expectedKind) === "RE-TREAD";
}

export function tyreKindOk(value: string): boolean {
  return tyreConditionOk(value);
}

export function tyreKmRun(fittedKm: number | null, removedKm: number | null, currentKm: number | null): number {
  if (fittedKm == null) return 0;
  const end = removedKm ?? currentKm;
  if (end == null || end < fittedKm) return 0;
  return end - fittedKm;
}

export function tyreCostPerKm(costKes: number, km: number): number | null {
  if (km <= 0) return null;
  return Math.round((costKes / km) * 100) / 100;
}
