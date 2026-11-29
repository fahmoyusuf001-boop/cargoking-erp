export type VatBase = "CIF_DUTY_EXCISE" | "CIF_ONLY";
export type CurrencyCode = "KES" | "USD";

export function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export type DutyInput = {
  customsValue: number;
  dutyRate: number;
  exciseRate?: number;
  exciseAmount?: number;
  idfRate: number;
  rdlRate: number;
  vatRate: number;
  vatBase: VatBase;
};

export type DutyResult = {
  customsValue: number;
  importDuty: number;
  excise: number;
  idf: number;
  rdl: number;
  vatBaseAmount: number;
  vat: number;
  total: number;
};

export function calculateDuty(input: DutyInput): DutyResult {
  const customsValue = roundMoney(input.customsValue);
  const importDuty = roundMoney(customsValue * input.dutyRate);
  const excise =
    input.exciseAmount != null
      ? roundMoney(input.exciseAmount)
      : roundMoney(customsValue * (input.exciseRate ?? 0));
  const idf = roundMoney(customsValue * input.idfRate);
  const rdl = roundMoney(customsValue * input.rdlRate);
  const vatBaseAmount =
    input.vatBase === "CIF_ONLY" ? customsValue : roundMoney(customsValue + importDuty + excise);
  const vat = roundMoney(vatBaseAmount * input.vatRate);
  const total = roundMoney(importDuty + excise + idf + rdl + vat);
  return { customsValue, importDuty, excise, idf, rdl, vatBaseAmount, vat, total };
}

export type JobFigures = {
  disbursementsKes: number;
  agencyFeesKes: number;
  transportFeesKes: number;
  extraTransportBilledKes: number;
  tripCostsKes: number;
  facilitationAbsorbedKes: number;
  facilitationBilledKes: number;
};

export type JobSummary = {
  disbursements: number;
  fees: number;
  facilitationCost: number;
  spent: number;
  billed: number;
  profit: number;
};

/** Disbursements pass through. Profit is fees minus trip costs and facilitation absorbed. */
export function summariseJob(figures: JobFigures): JobSummary {
  const disbursements = roundMoney(figures.disbursementsKes);
  const facilitationCost = roundMoney(figures.facilitationAbsorbedKes + figures.facilitationBilledKes);
  const fees = roundMoney(
    figures.agencyFeesKes +
      figures.transportFeesKes +
      figures.extraTransportBilledKes +
      figures.facilitationBilledKes,
  );
  const spent = roundMoney(disbursements + figures.tripCostsKes + facilitationCost);
  const billed = roundMoney(disbursements + fees);
  const profit = roundMoney(billed - spent);
  return {
    disbursements,
    fees,
    facilitationCost,
    spent,
    billed,
    profit,
  };
}

export function toKes(amount: number, currency: CurrencyCode, fxRate: number): number {
  if (currency === "KES") return roundMoney(amount);
  return roundMoney(amount * fxRate);
}

export type DemurrageInput = {
  startDate: string;
  returnDate: string;
  freeDays: number;
  dailyRate: number;
};

export function calculateDemurrage(input: DemurrageInput): {
  daysOut: number;
  daysCharged: number;
  amount: number | null;
  rateNeeded: boolean;
} {
  const daysOut = Math.max(0, daysBetweenSafe(input.startDate, input.returnDate));
  const daysCharged = Math.max(0, daysOut - input.freeDays);
  if (daysCharged === 0) return { daysOut, daysCharged, amount: 0, rateNeeded: false };
  if (!(input.dailyRate > 0)) return { daysOut, daysCharged, amount: null, rateNeeded: true };
  return {
    daysOut,
    daysCharged,
    amount: roundMoney(daysCharged * input.dailyRate),
    rateNeeded: false,
  };
}

function daysBetweenSafe(from: string, to: string): number {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function formatMoney(amount: number, currency: CurrencyCode = "KES"): string {
  const formatted = new Intl.NumberFormat("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${currency} ${formatted}`;
}

export function formatContainerQty(
  cargoType: "CONTAINERISED" | "LOOSE" | "MIXED",
  sizes: string[],
): string {
  if (cargoType === "LOOSE") return "LOOSE";
  const counts = new Map<string, number>();
  for (const raw of sizes) {
    const size = String(raw).replace(/\D/g, "") || String(raw);
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  const parts = [...counts.entries()]
    .sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0]))
    .map(([size, n]) => `${n}X${size}`);
  if (parts.length === 0) return cargoType === "MIXED" ? "LOOSE" : "—";
  if (cargoType === "MIXED") return `${parts.join(", ")} + LOOSE`;
  return parts.join(", ");
}

export function needsApproval(amountKes: number, limitKes: number, isOwner: boolean): boolean {
  if (isOwner) return false;
  return amountKes > limitKes;
}
