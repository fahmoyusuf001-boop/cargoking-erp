import { addDays } from "@/lib/dates";
import { normToken } from "@/lib/kpa-vessels";

/** A vessel at Mombasa: anchorage, berth, discharge, or already sailed. Expected is not arrival. */
const ARRIVED = new Set(["AT_ANCHORAGE", "BERTHED", "DISCHARGING", "SAILED"]);

export function vesselHasArrived(status: string | null | undefined): boolean {
  return ARRIVED.has(status || "");
}

export function vesselKey(name: string | null | undefined, voyage: string | null | undefined): string {
  return `${normToken(name || "")}|${normToken(voyage || "")}`;
}

export function estimatedPortDay(eta: string | null | undefined): string | null {
  const day = (eta || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return addDays(day, 1);
}

export type PortDate = { value: string | null; estimated: boolean; confirmed: boolean };

/**
 * A real staff date stays confirmed. A blank save never locks the field:
 * an arrived vessel with no date is filled with ETA + 1 as an estimate.
 */
export function settlePortDate(input: {
  arrived: boolean;
  eta: string | null | undefined;
  current: string | null | undefined;
  estimated: boolean;
  confirmed: boolean;
  submitted?: string | null;
  fromStaff: boolean;
}): PortDate {
  const current = (input.current || "").trim().slice(0, 10) || null;
  const submitted = (input.submitted || "").trim().slice(0, 10) || null;
  const unchangedEstimate = Boolean(input.estimated && !input.confirmed && submitted && current && submitted === current);
  if (input.fromStaff && submitted && !unchangedEstimate) return { value: submitted, estimated: false, confirmed: true };
  const actual = Boolean(current) && (input.confirmed || !input.estimated);
  if (actual) return { value: current, estimated: false, confirmed: true };
  if (!input.arrived) return { value: null, estimated: false, confirmed: false };
  const next = estimatedPortDay(input.eta);
  if (!next) return { value: null, estimated: false, confirmed: false };
  return { value: next, estimated: true, confirmed: false };
}

/** A confirmed flag with no date was a blank save. It must not block ETA + 1. */
export function blankConfirmShouldUnlock(confirmed: boolean, date: string | null | undefined): boolean {
  return confirmed && !(date || "").trim();
}

export function fetchFailureDetail(error: unknown): string {
  if (!(error instanceof Error)) return "check failed";
  const cause = (error as { cause?: unknown }).cause;
  const coded = (cause && typeof cause === "object" ? cause : error) as { code?: string; syscall?: string; message?: string };
  const parts = [error.message];
  if (coded.code) parts.push(coded.code);
  if (coded.syscall) parts.push(coded.syscall);
  if (cause instanceof Error && cause.message && cause.message !== error.message) parts.push(cause.message);
  const text = parts.filter(Boolean).join(" · ");
  return text.slice(0, 400) || "check failed";
}

export function arrivalLabel(input: { arrivedAt: Date | string | null | undefined; source: string | null | undefined; hold: boolean; by?: string | null }): string {
  if (input.hold) return "Held: not arrived at Mombasa";
  if (!input.arrivedAt) return "";
  const how = input.source === "MANUAL" ? "manual" : "automatic";
  const when = typeof input.arrivedAt === "string" ? input.arrivedAt.slice(0, 10) : input.arrivedAt.toISOString().slice(0, 10);
  return `Arrived Mombasa · ${how} · ${when.split("-").reverse().join("/")}${input.by ? ` · ${input.by}` : ""}`;
}

export function onDeliveryBoard(input: { discharge: string | null; gate: string | null }): boolean {
  return Boolean(input.discharge || input.gate);
}

export const ESTIMATED_DISCHARGE_NOTE = "Moved here by the system — please confirm actual discharge";

/** True while a discharge or gate-in date is still the system ETA + 1 estimate. */
export function showsEstimatedDischargeNote(input: { dischargeEstimated?: boolean; gateEstimated?: boolean }): boolean {
  return Boolean(input.dischargeEstimated || input.gateEstimated);
}
