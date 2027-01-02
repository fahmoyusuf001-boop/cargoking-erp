import { clockTime } from "@/lib/dates";
import { EXTRA_CHARGE_TYPES, statementExtra } from "@/lib/office";
import { can, isAdmin, type Principal } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";

export type CorrectionAction = "VOID" | "EDIT";

export type ChargeSnapshot = {
  kind: string;
  status: string;
  chargeType: string;
  description: string | null;
  amount: number;
  approvedAmount: number | null;
  paidAmount: number | null;
  currency: string;
  paidAt: string | null;
};

export type CorrectionProposal = {
  amount?: number | null;
  currency?: string | null;
  chargeType?: string | null;
  description?: string | null;
  paidAmount?: number | null;
  paidAt?: string | null;
};

export type CorrectionDiff = { field: string; from: string; to: string };

export function canRequestChargeCorrection(user: Principal | null | undefined): boolean {
  return can(user, "ACCOUNTS", "edit") || isAdmin(user) || isSuperAdmin(user);
}

export function canDecideChargeCorrection(user: Principal | null | undefined): boolean {
  return isAdmin(user) || isSuperAdmin(user);
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function sameMoney(left: number, right: number): boolean {
  return Math.round(left * 100) === Math.round(right * 100);
}

export function proposalFromFields(fields: Record<string, string>): CorrectionProposal {
  const proposal: CorrectionProposal = {};
  const amount = fields.amount?.trim();
  if (amount) proposal.amount = Number(amount);
  const currency = fields.currency?.trim().toUpperCase();
  if (currency) proposal.currency = currency;
  const chargeType = fields.chargeType?.trim();
  if (chargeType) proposal.chargeType = chargeType;
  const description = fields.description?.trim();
  if (description) proposal.description = description;
  const paidAmount = fields.paidAmount?.trim();
  if (paidAmount) proposal.paidAmount = Number(paidAmount);
  const paidAt = fields.paidAt?.trim();
  if (paidAt) proposal.paidAt = paidAt;
  return proposal;
}

export function readProposal(value: unknown): CorrectionProposal {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const row = value as Record<string, unknown>;
  const proposal: CorrectionProposal = {};
  if (typeof row.amount === "number") proposal.amount = row.amount;
  if (typeof row.currency === "string") proposal.currency = row.currency;
  if (typeof row.chargeType === "string") proposal.chargeType = row.chargeType;
  if (typeof row.description === "string") proposal.description = row.description;
  if (typeof row.paidAmount === "number") proposal.paidAmount = row.paidAmount;
  if (typeof row.paidAt === "string") proposal.paidAt = row.paidAt;
  return proposal;
}

export function readSnapshot(value: unknown): ChargeSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.kind !== "string" || typeof row.status !== "string") return null;
  return {
    kind: row.kind,
    status: row.status,
    chargeType: typeof row.chargeType === "string" ? row.chargeType : "",
    description: typeof row.description === "string" ? row.description : null,
    amount: typeof row.amount === "number" ? row.amount : 0,
    approvedAmount: typeof row.approvedAmount === "number" ? row.approvedAmount : null,
    paidAmount: typeof row.paidAmount === "number" ? row.paidAmount : null,
    currency: typeof row.currency === "string" ? row.currency : "KSH",
    paidAt: typeof row.paidAt === "string" ? row.paidAt : null,
  };
}

function correctable(current: ChargeSnapshot): boolean {
  return current.status === "APPROVED" || current.paidAmount != null;
}

export function correctionIssue(current: ChargeSnapshot, action: string, reason: string, proposal: CorrectionProposal): string | null {
  if (current.kind !== "EXTRA" && current.kind !== "DO") return "Only a shipping payment or an extra charge can be corrected";
  if (current.status === "VOID") return "This charge is already voided";
  if (!correctable(current)) return "Corrections are for an approved or paid charge";
  if (reason.trim().length < 8) return "A reason of at least 8 characters is required";
  if (action === "VOID") return null;
  if (action !== "EDIT") return "Choose void or edit";
  if (proposal.amount != null && !(proposal.amount > 0)) return "Amount must be greater than zero";
  if (proposal.paidAmount != null && !(proposal.paidAmount > 0)) return "Paid amount must be greater than zero";
  if (proposal.currency != null && proposal.currency !== "USD" && proposal.currency !== "KSH") return "Currency must be USD or KSH";
  if (proposal.chargeType != null && proposal.chargeType !== current.chargeType) {
    if (current.kind === "EXTRA" && !EXTRA_CHARGE_TYPES.some((type) => type.key === proposal.chargeType)) return "Choose a charge type";
    if (current.kind !== "EXTRA") return "A shipping payment stays a shipping charge";
  }
  const nextType = proposal.chargeType || current.chargeType;
  const nextDescription = proposal.description ?? current.description ?? "";
  if (nextType === "OTHER" && !nextDescription.trim()) return "Other needs a description";
  if (proposal.paidAt && !clockTime(proposal.paidAt)) return "Paid at must be a date and time";
  if (correctionDiffs(current, "EDIT", proposal).length === 0) return "Change at least one field, or choose void";
  return null;
}

export function correctionDiffs(current: ChargeSnapshot, action: CorrectionAction, proposal: CorrectionProposal): CorrectionDiff[] {
  if (action === "VOID") return [{ field: "Status", from: current.status, to: "VOID" }];
  const next = applyChargeFields(current, "EDIT", proposal);
  const diffs: CorrectionDiff[] = [];
  if (!sameMoney(next.amount, current.amount)) diffs.push({ field: "Amount", from: String(current.amount), to: String(next.amount) });
  if (next.currency !== current.currency) diffs.push({ field: "Currency", from: current.currency, to: next.currency });
  if (next.chargeType !== current.chargeType) diffs.push({ field: "Charge type", from: current.chargeType, to: next.chargeType });
  if ((next.description || "") !== (current.description || "")) diffs.push({ field: "Description", from: current.description || "—", to: next.description || "—" });
  if ((next.paidAmount ?? null) !== (current.paidAmount ?? null) && !(next.paidAmount != null && current.paidAmount != null && sameMoney(next.paidAmount, current.paidAmount))) {
    diffs.push({ field: "Paid amount", from: current.paidAmount == null ? "—" : String(current.paidAmount), to: next.paidAmount == null ? "—" : String(next.paidAmount) });
  }
  if (proposal.paidAt) diffs.push({ field: "Paid at", from: current.paidAt || "—", to: proposal.paidAt });
  return diffs;
}

/** The charge after an approved correction. Paying never adds a second row, and voiding drops it from statements. */
export function applyChargeFields(current: ChargeSnapshot, action: CorrectionAction, proposal: CorrectionProposal): ChargeSnapshot {
  if (action === "VOID") return { ...current, status: "VOID" };
  const next: ChargeSnapshot = { ...current };
  if (proposal.amount != null && proposal.amount > 0 && !sameMoney(proposal.amount, current.amount)) {
    next.amount = money(proposal.amount);
    if (current.status === "APPROVED" || current.approvedAmount != null) next.approvedAmount = next.amount;
  }
  if (proposal.currency === "USD" || proposal.currency === "KSH") next.currency = proposal.currency;
  if (proposal.chargeType && (current.kind !== "EXTRA" || EXTRA_CHARGE_TYPES.some((type) => type.key === proposal.chargeType))) next.chargeType = proposal.chargeType;
  if (proposal.description != null && proposal.description.trim()) next.description = proposal.description.trim();
  if (proposal.paidAmount != null && proposal.paidAmount > 0) next.paidAmount = money(proposal.paidAmount);
  if (proposal.paidAt) next.paidAt = proposal.paidAt;
  return next;
}

export function statementExtraTotal(rows: { kind: string; status: string; amount: number }[]): number {
  return rows.filter((row) => statementExtra(row)).reduce((sum, row) => sum + row.amount, 0);
}
