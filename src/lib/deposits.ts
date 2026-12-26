import { daysBetween, formatDisplayDate, isoDate } from "@/lib/dates";

export const DEPOSIT_REFUNDS = "deposit_refunds";
export const DEPOSIT_PROOF_SLOT = "depositproof";
export const DEPOSIT_REFUND_SLOT = "depositrefund";
export const DEPOSIT_CURRENCIES = ["USD", "KES", "EUR"] as const;
export type DepositCurrency = (typeof DEPOSIT_CURRENCIES)[number];
export type DepositAnswer = "yes" | "no" | "";

const STAGE_KEYS = ["issued", "paid", "lodged", "telexConfirmed", "telexConfirmedBy", "issuedAt", "paidAt"] as const;

export function money(value: number): number {
  return Math.round(value * 100) / 100;
}

export function depositAnswerOf(value: boolean | null | undefined): DepositAnswer {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "";
}

/** The only D.O column this answer writes. The stage flags stay as they are. */
export function depositNeededPatch(answer: "yes" | "no"): { containerDepositNeeded: boolean } {
  return { containerDepositNeeded: answer === "yes" };
}

export function depositRecordPatch(input: {
  shippingLine: string;
  amount: number;
  currency: string;
  approvedBy: string;
  paidOn: string;
  proofFileId?: string | null;
}): { shippingLine: string; amount: number; currency: string; approvedBy: string; paidOn: string; proofFileId: string | null } {
  return {
    shippingLine: input.shippingLine.trim(),
    amount: money(input.amount),
    currency: input.currency.trim().toUpperCase(),
    approvedBy: input.approvedBy.trim(),
    paidOn: input.paidOn,
    proofFileId: input.proofFileId || null,
  };
}

export function depositLeavesDoStage(patch: object): boolean {
  return STAGE_KEYS.every((key) => !(key in patch));
}

export function depositStatusIssues(input: {
  answer: DepositAnswer;
  shippingLine?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  approvedBy?: string | null;
  paidOn?: string | null;
  hasProof?: boolean;
  requireProof?: boolean;
}): string[] {
  if (input.answer !== "yes" && input.answer !== "no") return ["Choose Yes or No for container deposit needed"];
  if (input.answer === "no") return [];
  const issues: string[] = [];
  if (!input.shippingLine?.trim()) issues.push("Shipping line name is required");
  const amount = typeof input.amount === "number" ? input.amount : Number(String(input.amount || "").replace(/,/g, ""));
  if (!(amount > 0)) issues.push("Deposit amount must be greater than 0");
  const currency = (input.currency || "").trim().toUpperCase();
  if (!DEPOSIT_CURRENCIES.includes(currency as DepositCurrency)) issues.push("Choose a currency");
  if (!input.approvedBy?.trim()) issues.push("Approved by is required");
  if (!input.paidOn?.trim()) issues.push("Date paid is required");
  if (input.requireProof !== false && !input.hasProof) issues.push("Proof of deposit paid is required");
  return issues;
}

export function shortAmount(paid: number, received: number): number {
  return Math.max(0, money(paid - received));
}

export function refundIssues(input: {
  paid: number;
  received: number | string;
  collectedBy?: string | null;
  refundDate?: string | null;
  hasProof?: boolean;
  shortReason?: string | null;
  overNote?: string | null;
}): string[] {
  const issues: string[] = [];
  if (!input.collectedBy?.trim()) issues.push("Collected by is required");
  if (!input.refundDate?.trim()) issues.push("Refund date is required");
  const received = typeof input.received === "number" ? input.received : Number(String(input.received || "").replace(/,/g, ""));
  if (!(received > 0)) issues.push("Amount received must be greater than 0");
  if (!input.hasProof) issues.push("Refund proof is required");
  if (!Number.isFinite(received)) return issues;
  const gap = money(input.paid - received);
  if (gap > 0 && !input.shortReason?.trim()) issues.push("Reason for short refund is required");
  if (gap < 0 && !input.overNote?.trim()) issues.push("Amount received is more than the deposit. A note is required");
  return issues;
}

export function daysOutstanding(paidOn: string | null, today: string, refundedOn?: string | null): number {
  const start = (paidOn || "").slice(0, 10);
  const end = (refundedOn || today || "").slice(0, 10);
  if (!start || !end) return 0;
  return Math.max(0, daysBetween(start, end));
}

export function heldByCurrency(rows: { currency: string; amount: number }[]): { currency: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const currency = row.currency.trim().toUpperCase() || "—";
    totals.set(currency, money((totals.get(currency) || 0) + row.amount));
  }
  return [...totals.entries()].map(([currency, total]) => ({ currency, total })).sort((a, b) => a.currency.localeCompare(b.currency));
}

export function lineSummary(rows: { shippingLine: string; currency: string; amount: number; days: number }[]): { line: string; count: number; totals: { currency: string; total: number }[]; oldest: number }[] {
  const groups = new Map<string, { count: number; amounts: { currency: string; amount: number }[]; oldest: number }>();
  for (const row of rows) {
    const line = row.shippingLine.trim() || "—";
    const group = groups.get(line) || { count: 0, amounts: [], oldest: 0 };
    group.count += 1;
    group.amounts.push({ currency: row.currency, amount: row.amount });
    group.oldest = Math.max(group.oldest, row.days);
    groups.set(line, group);
  }
  return [...groups.entries()]
    .map(([line, group]) => ({ line, count: group.count, totals: heldByCurrency(group.amounts), oldest: group.oldest }))
    .sort((a, b) => Math.max(...b.totals.map((item) => item.total), 0) - Math.max(...a.totals.map((item) => item.total), 0) || a.line.localeCompare(b.line));
}

export function depositBanner(state: "none" | "pending" | "refunded", since?: string | null, refundedOn?: string | null): string {
  if (state === "pending") {
    const when = since ? formatDisplayDate(isoDate(since) || since) : "";
    return when && when !== "—" ? `Pending deposit since ${when}` : "Pending deposit";
  }
  if (state === "refunded") {
    const when = refundedOn ? formatDisplayDate(isoDate(refundedOn) || refundedOn) : "";
    return when && when !== "—" ? `Refunded ${when}` : "Refunded";
  }
  return "";
}
