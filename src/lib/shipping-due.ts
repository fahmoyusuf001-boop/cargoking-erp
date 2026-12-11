export type DueChargeInput = {
  id: string;
  blId: string;
  consignee: string;
  client: string;
  blNumber: string;
  goods: string;
  shippingLine: string;
  containers: { size: string; number: string }[];
  charge: string;
  approvedBy: string;
  approvedAt: string;
  currency: "USD" | "KSH";
  amount: number;
  doPaid: boolean;
  popAttached?: boolean;
  paidAt?: string;
  paidBy?: string;
  popId?: string;
  popName?: string;
  entryNumber?: string;
  entryRegisteredAt?: Date | null;
};

export type DueLine = DueChargeInput & {
  containersLabel: string;
  usd: number;
  ksh: number;
  flag: string;
};

export function containerCell(containers: { size: string; number: string }[]): string {
  if (!containers.length) return "—";
  const groups = new Map<string, string[]>();
  for (const container of containers) {
    const list = groups.get(container.size) ?? [];
    list.push(container.number);
    groups.set(container.size, list);
  }
  return [...groups.entries()].map(([size, numbers]) => `${numbers.length} x ${size}: ${numbers.join(", ")}`).join("; ");
}

export function dueMoney(amount: number, currency: "USD" | "KSH", rate: number): { usd: number; ksh: number } {
  const fx = rate > 0 ? rate : 1;
  const round = (value: number) => Math.round(value * 100) / 100;
  if (currency === "USD") return { usd: round(amount), ksh: round(amount * fx) };
  return { ksh: round(amount), usd: round(amount / fx) };
}

function cleared(charge: DueChargeInput): boolean {
  return Boolean(charge.doPaid && charge.popAttached);
}

/** Approved shipping charges still unpaid. A charge leaves this list only when DO Paid is ticked and a proof of payment is attached. */
export function shippingDueLines(charges: DueChargeInput[], onDate: string | null, rate: number): DueLine[] {
  const counts = new Map<string, number>();
  for (const charge of charges) counts.set(charge.blId, (counts.get(charge.blId) ?? 0) + 1);
  const lines: DueLine[] = [];
  for (const charge of charges) {
    if (cleared(charge)) continue;
    if (onDate && charge.approvedAt.slice(0, 10) !== onDate) continue;
    const duplicate = (counts.get(charge.blId) ?? 0) > 1;
    const money = dueMoney(charge.amount, charge.currency, rate);
    const flags = [duplicate ? "BL appears more than once" : "", charge.doPaid && !charge.popAttached ? "DO Paid has no proof of payment" : ""].filter(Boolean);
    lines.push({ ...charge, containersLabel: containerCell(charge.containers), ...money, flag: flags.join(". ") });
  }
  return lines;
}

/** Charges that left the due list. The payment row is kept. */
export function shippingClearedLines(charges: DueChargeInput[], rate: number): DueLine[] {
  return charges.filter(cleared).map((charge) => ({ ...charge, containersLabel: containerCell(charge.containers), ...dueMoney(charge.amount, charge.currency, rate), flag: "" }));
}

export function dueTotals(lines: DueLine[]): { usd: number; ksh: number } {
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    usd: round(lines.reduce((sum, line) => sum + line.usd, 0)),
    ksh: round(lines.reduce((sum, line) => sum + line.ksh, 0)),
  };
}

export function nextScdNumber(year: number, numbers: string[]): string {
  const prefix = `SCD-${year}-`;
  let max = 0;
  for (const number of numbers) {
    if (!number.startsWith(prefix)) continue;
    const seq = Number(number.slice(prefix.length));
    if (Number.isFinite(seq) && seq > max) max = seq;
  }
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

export function amountChangeResetsApproval(
  status: string,
  previousAmount: number,
  previousCurrency: string,
  nextAmount: number,
  nextCurrency: string,
): boolean {
  return status === "APPROVED" && (previousAmount !== nextAmount || previousCurrency !== nextCurrency);
}
