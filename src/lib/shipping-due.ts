export type DueChargeInput = {
  id: string;
  blId: string;
  consignee: string;
  client: string;
  blNumber: string;
  containerBadge?: string;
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
  kind?: string;
  chargeType?: string;
  description?: string;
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

/** An extra charge is paid only when its own amount is recorded. The shipping delivery order's payment does not clear it. */
export function dueSettlement(input: { kind: string; paidAmount: number | null; shippingPaid: boolean; ownPop: boolean; shippingPop: boolean }): { doPaid: boolean; popAttached: boolean } {
  if (input.kind === "EXTRA") return { doPaid: input.paidAmount != null, popAttached: input.ownPop };
  return { doPaid: input.shippingPaid, popAttached: input.shippingPop };
}

/** Approved shipping charges still unpaid. A charge leaves this list only when DO Paid is ticked and a proof of payment is attached. */
export function shippingDueLines(charges: DueChargeInput[], onDate: string | null, rate: number): DueLine[] {
  const counts = new Map<string, number>();
  for (const charge of charges) {
    if (cleared(charge)) continue;
    counts.set(charge.blId, (counts.get(charge.blId) ?? 0) + 1);
  }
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

/** Keep the ticked rows, in the order they were ticked on the list. Ids that are not on the list are ignored. */
export function pickDueLines(lines: DueLine[], ids: string[]): DueLine[] {
  const order = new Map(ids.map((id, index) => [id, index]));
  return lines.filter((line) => order.has(line.id)).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export function selectionLabel(count: number, usd: number, ksh: number): string {
  const money = (value: number) => value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${count} selected - USD ${money(usd)} / KSh ${money(ksh)}`;
}

export function dueTotals(lines: { usd: number; ksh: number }[]): { usd: number; ksh: number } {
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    usd: round(lines.reduce((sum, line) => sum + line.usd, 0)),
    ksh: round(lines.reduce((sum, line) => sum + line.ksh, 0)),
  };
}

const SHIPPING_LINE_NAMES: Record<string, string> = {
  MAERSK: "MAERSK",
  MEARSK: "MAERSK",
  EVE: "EVERGREEN",
  EVERGREEN: "EVERGREEN",
};

/** Group a shipping line. Known spellings share one name. Anything else is upper case. A blank line is unknown. */
export function shippingLineLabel(name: string | null | undefined): string {
  const raw = (name || "").trim();
  if (!raw || raw === "—" || raw === "-") return "—";
  const key = raw.replace(/\s+/g, " ").toUpperCase();
  return SHIPPING_LINE_NAMES[key] || key;
}

export type DueGroup = { label: string; files: number; usd: number; ksh: number };

function groupDue(lines: DueLine[], labelOf: (line: DueLine) => string): DueGroup[] {
  const buckets = new Map<string, { files: number; usd: number; ksh: number }>();
  for (const line of lines) {
    const label = labelOf(line);
    const bucket = buckets.get(label) ?? { files: 0, usd: 0, ksh: 0 };
    bucket.files += 1;
    bucket.usd += line.usd;
    bucket.ksh += line.ksh;
    buckets.set(label, bucket);
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return [...buckets.entries()]
    .map(([label, bucket]) => ({ label, files: bucket.files, usd: round(bucket.usd), ksh: round(bucket.ksh) }))
    .sort((a, b) => b.usd - a.usd || a.label.localeCompare(b.label));
}

/** One row per client, highest USD first. The rows add up to the printout total. */
export function dueClientSummary(lines: DueLine[]): DueGroup[] {
  return groupDue(lines, (line) => (line.client || "").trim() || "—");
}

/** One row per shipping line. Case and the known spellings are grouped. */
export function dueShippingLineSummary(lines: DueLine[]): DueGroup[] {
  return groupDue(lines, (line) => shippingLineLabel(line.shippingLine));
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
