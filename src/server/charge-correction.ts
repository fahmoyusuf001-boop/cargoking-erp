import { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { containerSummary } from "@/lib/office";
import {
  applyChargeFields,
  canDecideChargeCorrection,
  canRequestChargeCorrection,
  correctionDiffs,
  correctionIssue,
  readProposal,
  readSnapshot,
  type ChargeSnapshot,
  type CorrectionAction,
  type CorrectionProposal,
} from "@/lib/charge-correction";
import { chargeLabel } from "@/lib/office";
import { clockTime } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import type { Principal } from "@/lib/permissions";
import { OfficeError } from "@/server/office-store";

type PaymentRow = {
  id: string;
  blId: string;
  kind: string;
  chargeType: string;
  description: string | null;
  amount: { toString(): string } | number;
  approvedAmount: { toString(): string } | number | null;
  paidAmount: { toString(): string } | number | null;
  currency: string;
  status: string;
  paidAt: Date | null;
  bl?: { blNumber: string };
};

function num(value: { toString(): string } | number | null | undefined): number | null {
  if (value == null) return null;
  return Number(value);
}

export function snapshotOf(payment: PaymentRow): ChargeSnapshot {
  return {
    kind: payment.kind,
    status: payment.status,
    chargeType: payment.chargeType,
    description: payment.description,
    amount: num(payment.amount) ?? 0,
    approvedAmount: num(payment.approvedAmount),
    paidAmount: num(payment.paidAmount),
    currency: payment.currency === "USD" ? "USD" : "KSH",
    paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
  };
}

function asAction(value: string): CorrectionAction {
  return value === "VOID" ? "VOID" : "EDIT";
}

async function loadPayment(paymentId: string) {
  return prisma.paymentRequest.findUnique({
    where: { id: paymentId },
    include: { bl: { select: { blNumber: true } } },
  });
}

async function writeCorrection(payment: PaymentRow, actor: Principal, action: CorrectionAction, proposal: CorrectionProposal, reason: string, mode: "request" | "apply") {
  const current = snapshotOf(payment);
  const issue = correctionIssue(current, action, reason, proposal);
  if (issue) throw new OfficeError(issue);
  const storedProposal = action === "VOID" ? {} : proposal;
  const label = chargeLabel(payment.kind, payment.chargeType, payment.description);
  await prisma.$transaction(async (tx) => {
    const waiting = await tx.chargeCorrection.findFirst({ where: { paymentId: payment.id, status: "PENDING" }, select: { id: true } });
    if (waiting) throw new OfficeError("A correction for this charge is already waiting for Admin");
    if (mode === "apply") {
      await applyOn(tx, payment, actor, action, proposal, reason);
    }
    await tx.chargeCorrection.create({
      data: {
        paymentId: payment.id,
        blId: payment.blId,
        action,
        reason: reason.trim(),
        status: mode === "apply" ? "APPROVED" : "PENDING",
        proposed: storedProposal as Prisma.InputJsonValue,
        before: current as Prisma.InputJsonValue,
        requestedById: actor.id,
        requestedByName: actor.name,
        decidedById: mode === "apply" ? actor.id : null,
        decidedByName: mode === "apply" ? actor.name : null,
        decidedAt: mode === "apply" ? new Date() : null,
      },
    });
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        kind: mode === "apply" ? "CORRECTION_APPLIED" : "CORRECTION_REQUESTED",
        actorName: actor.name,
        note: `${action === "VOID" ? "Void" : "Edit"} ${label}. ${reason.trim()}`,
      },
    });
  });
  const diffs = correctionDiffs(current, action, proposal);
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "PaymentRequest",
    entityId: payment.id,
    blId: payment.blId,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: mode === "apply"
      ? `Correction applied by ${actor.name} on ${payment.bl?.blNumber || "BL"}: ${label}. ${reason.trim()}`
      : `Correction requested by ${actor.name} on ${payment.bl?.blNumber || "BL"}: ${label}. Waiting for Admin. ${reason.trim()}`,
    before: current,
    after: mode === "apply" ? applyChargeFields(current, action, proposal) : { status: "PENDING", action, proposal: storedProposal, diffs },
  });
}

type Tx = Prisma.TransactionClient;

async function applyOn(tx: Tx, payment: PaymentRow, actor: Principal, action: CorrectionAction, proposal: CorrectionProposal, reason: string) {
  const current = snapshotOf(payment);
  const issue = correctionIssue(current, action, reason, proposal);
  if (issue) throw new OfficeError(issue);
  const next = applyChargeFields(current, action, proposal);
  const paidAt = action === "EDIT" && proposal.paidAt ? clockTime(proposal.paidAt) : null;
  if (action === "EDIT" && proposal.paidAt && !paidAt) throw new OfficeError("Paid at must be a date and time");
  await tx.paymentRequest.update({
    where: { id: payment.id },
    data: {
      status: next.status,
      amount: next.amount,
      approvedAmount: next.approvedAmount,
      currency: next.currency,
      chargeType: next.chargeType,
      description: next.description,
      paidAmount: next.paidAmount,
      ...(paidAt ? { paidAt } : {}),
      ...(action === "VOID" ? { rejectReason: reason.trim(), reviewedById: actor.id, reviewedAt: new Date() } : {}),
    },
  });
  if (payment.kind === "DO" && paidAt) {
    await tx.doRecord.updateMany({ where: { blId: payment.blId }, data: { paidAt } });
  }
}

export async function requestOrApplyCorrection(
  actor: Principal,
  input: { paymentId: string; action: string; reason: string; proposal: CorrectionProposal; applyNow: boolean },
) {
  if (!canRequestChargeCorrection(actor)) throw new OfficeError("Only Accounts can request a correction.", 403);
  if (input.applyNow && !canDecideChargeCorrection(actor)) throw new OfficeError("Only an Admin can apply a correction directly.", 403);
  const payment = await loadPayment(input.paymentId);
  if (!payment) throw new OfficeError("Charge not found", 404);
  const action = asAction(input.action);
  if (input.action !== "VOID" && input.action !== "EDIT") throw new OfficeError("Choose void or edit");
  await writeCorrection(payment, actor, action, input.proposal, input.reason, input.applyNow ? "apply" : "request");
  return payment.blId;
}

export async function decideChargeCorrection(actor: Principal, requestId: string, decision: "APPROVE" | "REJECT", note: string) {
  if (!canDecideChargeCorrection(actor)) throw new OfficeError("Only an Admin can decide a correction.", 403);
  const request = await prisma.chargeCorrection.findUnique({ where: { id: requestId }, include: { payment: { include: { bl: { select: { blNumber: true } } } } } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This correction is no longer waiting", 404);
  const payment = request.payment;
  const proposal = readProposal(request.proposed);
  const action = asAction(request.action);
  const reason = request.reason;
  if (decision === "REJECT") {
    await prisma.chargeCorrection.update({
      where: { id: request.id },
      data: { status: "REJECTED", decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date(), decideNote: note.trim() || null },
    });
    await prisma.paymentEvent.create({
      data: { paymentId: payment.id, kind: "CORRECTION_REJECTED", actorName: actor.name, note: note.trim() || "Rejected" },
    });
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "PaymentRequest",
      entityId: payment.id,
      blId: payment.blId,
      module: "ACCOUNTS",
      moneyRecord: true,
      summary: `Correction rejected by ${actor.name} on ${payment.bl.blNumber}. The charge was left as it is.${note.trim() ? ` ${note.trim()}` : ""}`,
      before: snapshotOf(payment),
      after: snapshotOf(payment),
    });
    return payment.blId;
  }
  const current = snapshotOf(payment);
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.chargeCorrection.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: { status: "APPROVED", decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date(), decideNote: note.trim() || null },
    });
    if (claimed.count !== 1) throw new OfficeError("This correction is no longer waiting");
    await applyOn(tx, payment, actor, action, proposal, reason);
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        kind: "CORRECTION_APPROVED",
        actorName: actor.name,
        note: `${action === "VOID" ? "Void" : "Edit"} approved. ${reason}`,
      },
    });
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "PaymentRequest",
    entityId: payment.id,
    blId: payment.blId,
    module: "ACCOUNTS",
    moneyRecord: true,
    summary: `Correction approved by ${actor.name} on ${payment.bl.blNumber}: ${chargeLabel(payment.kind, payment.chargeType, payment.description)}. ${reason}`,
    before: readSnapshot(request.before) ?? current,
    after: applyChargeFields(current, action, proposal),
  });
  return payment.blId;
}

export async function listPendingChargeCorrections() {
  const rows = await prisma.chargeCorrection.findMany({
    where: { status: "PENDING" },
    orderBy: { requestedAt: "asc" },
    include: { payment: true, bl: { select: { blNumber: true, consignee: { select: { name: true } }, containers: { select: { size: true, containerType: true } } } } },
  });
  return rows.map((row) => {
    const before = readSnapshot(row.before) ?? snapshotOf(row.payment);
    const proposal = readProposal(row.proposed);
    const action = asAction(row.action);
    return {
      id: row.id,
      paymentId: row.paymentId,
      blId: row.blId,
      blNumber: row.bl.blNumber,
      containerBadge: containerSummary(row.bl.containers),
      consignee: row.bl.consignee.name,
      action,
      reason: row.reason,
      requestedByName: row.requestedByName,
      requestedAt: row.requestedAt,
      label: chargeLabel(row.payment.kind, before.chargeType, before.description),
      currency: before.currency,
      diffs: correctionDiffs(before, action, proposal),
    };
  });
}

export async function countPendingChargeCorrections() {
  return prisma.chargeCorrection.count({ where: { status: "PENDING" } });
}

export async function pendingCorrectionPaymentIds() {
  const rows = await prisma.chargeCorrection.findMany({ where: { status: "PENDING" }, select: { paymentId: true } });
  return new Set(rows.map((row) => row.paymentId));
}

export async function pendingCorrectionPaymentIdsForBl(blId: string) {
  const rows = await prisma.chargeCorrection.findMany({ where: { blId, status: "PENDING" }, select: { paymentId: true } });
  return rows.map((row) => row.paymentId);
}
