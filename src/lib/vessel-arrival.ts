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
 * Confirmed dates stay put. An estimate follows ETA + 1 only after Mombasa arrival.
 * A staff change, including clearing the field, becomes confirmed and is not filled again.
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
  const locked = input.confirmed || (Boolean(current) && !input.estimated);
  if (locked) {
    if (!input.fromStaff) return { value: current, estimated: false, confirmed: true };
    return { value: submitted, estimated: false, confirmed: true };
  }
  if (input.fromStaff && submitted !== current) return { value: submitted, estimated: false, confirmed: true };
  if (!input.arrived) return { value: null, estimated: false, confirmed: false };
  const next = estimatedPortDay(input.eta);
  if (!next) {
    if (input.estimated) return { value: null, estimated: false, confirmed: false };
    return { value: current, estimated: false, confirmed: false };
  }
  return { value: next, estimated: true, confirmed: false };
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
