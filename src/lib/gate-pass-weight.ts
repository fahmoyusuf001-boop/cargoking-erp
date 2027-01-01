import { containerKey } from "@/lib/field-loading";

/** Same red as `.container-weight` on Field Loading screens. */
export const GATE_PASS_WEIGHT_COLOR = "#dc2626";

export type GatePassWeightSource = {
  containerNumber?: string | null;
  containers?: { number: string; weightKg?: WeightValue }[] | null;
  cargoType?: string | null;
  looseWeightKg?: WeightValue;
  looseLines?: { weightKg?: WeightValue }[] | null;
  /** BL-level total, used only when a single-container file has no container weight. */
  blWeightKg?: WeightValue;
};

type WeightValue = number | string | { toString(): string } | null | undefined;

function positiveKg(value: WeightValue): number | null {
  if (value == null || value === "") return null;
  const kg = Number(typeof value === "object" ? value.toString() : value);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  return kg;
}

function formatKgNumber(kg: number): string {
  const rounded = Math.round(kg * 100) / 100;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function isLooseCargo(input: GatePassWeightSource): boolean {
  if ((input.containerNumber || "").trim()) return false;
  const cargo = String(input.cargoType || "").toUpperCase();
  if (cargo === "LOOSE") return true;
  return !(input.containers || []).length;
}

/** Thousands separators and `kg`. Missing or non-positive weights stay a dash. */
export function formatGatePassWeightKg(weightKg: WeightValue): string {
  const kg = positiveKg(weightKg);
  if (kg == null) return "—";
  return `${formatKgNumber(kg)} kg`;
}

/**
 * Container own weight first. A BL total is used only for a one-container file.
 * Loose cargo uses the BL loose weight, then the sum of loose lines when every line has a weight.
 * Never splits a multi-container BL total.
 */
export function lookupGatePassWeightKg(input: GatePassWeightSource): number | null {
  const containerNumber = (input.containerNumber || "").trim();
  const containers = input.containers || [];

  if (containerNumber) {
    const match = containers.find((container) => containerKey(container.number) === containerKey(containerNumber));
    const own = positiveKg(match?.weightKg);
    if (own != null) return own;
    if (match && containers.length === 1) return positiveKg(input.blWeightKg);
    return null;
  }

  if (!isLooseCargo(input)) return null;

  const loose = positiveKg(input.looseWeightKg);
  if (loose != null) return loose;
  const lines = input.looseLines || [];
  if (!lines.length) return positiveKg(input.blWeightKg);
  const weights = lines.map((line) => positiveKg(line.weightKg));
  if (weights.some((kg) => kg == null)) return null;
  return weights.reduce<number>((sum, kg) => sum + (kg ?? 0), 0);
}

export function gatePassContainerNumber(containerNumber: string | null | undefined): string {
  return (containerNumber || "").trim() || "Loose cargo";
}

/** Printed container cell: `MSKU1234567 — 24,500 kg`, or `—` when weight is missing. */
export function gatePassContainerLabel(containerNumber: string | null | undefined, weightKg: WeightValue): string {
  return `${gatePassContainerNumber(containerNumber)} — ${formatGatePassWeightKg(weightKg)}`;
}
