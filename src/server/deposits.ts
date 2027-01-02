import { writeAudit } from "@/lib/audit";
import { isoDate, nairobiToday } from "@/lib/dates";
import {
  DEPOSIT_PROOF_SLOT,
  DEPOSIT_REFUND_SLOT,
  DEPOSIT_REFUNDS,
  daysOutstanding,
  depositNeededPatch,
  depositRecordPatch,
  depositStatusIssues,
  money,
  refundIssues,
  shortAmount,
  type DepositAnswer,
} from "@/lib/deposits";
import { containerSummary } from "@/lib/office";
import { clientLabel } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { canRefundDeposits, canSeeDeposits, type Principal } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { officeAccessWhere } from "@/server/client-access";
import { OfficeError } from "@/server/office-store";

function day(value: string | null | undefined): Date | null {
  const iso = isoDate(value);
  if (!iso) return null;
  return new Date(`${iso}T12:00:00.000Z`);
}

async function currentProof(blId: string, slot: string) {
  return prisma.attachment.findFirst({
    where: { blId, slotKey: slot, superseded: false, missingNote: null },
    orderBy: { uploadedAt: "desc" },
  });
}

export async function applyContainerDeposit(
  actor: { id: string; name: string },
  blId: string,
  input: { answer: DepositAnswer; shippingLine?: string; amount?: string; currency?: string; approvedBy?: string; paidOn?: string; requireProof?: boolean },
) {
  const answer = input.answer === "yes" || input.answer === "no" ? input.answer : "";
  const proof = answer === "yes" ? await currentProof(blId, DEPOSIT_PROOF_SLOT) : null;
  const issues = depositStatusIssues({ ...input, answer, hasProof: Boolean(proof), requireProof: input.requireProof });
  if (issues.length) throw new OfficeError(issues[0]);
  if (answer !== "yes" && answer !== "no") throw new OfficeError("Choose Yes or No for container deposit needed");
  const record = await prisma.doRecord.findUnique({ where: { blId } });
  if (!record) throw new OfficeError("D.O status opens after the payment is recorded");
  const needed = depositNeededPatch(answer);
  await prisma.doRecord.update({ where: { blId }, data: needed });
  if (answer === "no") {
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "DoRecord",
      entityId: blId,
      blId,
      module: "DELIVERY",
      summary: `Container deposit needed: No, by ${actor.name}`,
      before: { containerDepositNeeded: record.containerDepositNeeded },
      after: needed,
    });
    return;
  }
  const paidOn = day(input.paidOn);
  if (!paidOn) throw new OfficeError("Date paid is required");
  const next = depositRecordPatch({
    shippingLine: input.shippingLine || "",
    amount: Number(String(input.amount || "").replace(/,/g, "")),
    currency: input.currency || "",
    approvedBy: input.approvedBy || "",
    paidOn: isoDate(paidOn) || "",
    proofFileId: proof?.storedFileId || null,
  });
  const existing = await prisma.containerDeposit.findUnique({ where: { blId } });
  const saved = await prisma.containerDeposit.upsert({
    where: { blId },
    create: { blId, shippingLine: next.shippingLine, amount: next.amount, currency: next.currency, approvedBy: next.approvedBy, paidOn, proofFileId: next.proofFileId, enteredById: actor.id },
    update: { shippingLine: next.shippingLine, amount: next.amount, currency: next.currency, approvedBy: next.approvedBy, paidOn, proofFileId: next.proofFileId || existing?.proofFileId || null },
  });
  await writeAudit({
    userId: actor.id,
    action: existing ? "UPDATE" : "CREATE",
    entity: "ContainerDeposit",
    entityId: saved.id,
    blId,
    module: "DELIVERY",
    moneyRecord: true,
    summary: existing
      ? `Container deposit updated by ${actor.name}. ${existing.currency} ${existing.amount} -> ${next.currency} ${next.amount}. Line ${existing.shippingLine} -> ${next.shippingLine}`
      : `Container deposit recorded by ${actor.name}. ${next.currency} ${next.amount}. Line ${next.shippingLine}. Approved by ${next.approvedBy}`,
    before: existing ? { shippingLine: existing.shippingLine, amount: Number(existing.amount), currency: existing.currency, approvedBy: existing.approvedBy } : null,
    after: next,
  });
}

function assertRefund(actor: Principal) {
  if (!canSeeDeposits(actor) || !canRefundDeposits(actor)) throw new OfficeError("You cannot mark deposit refunds", 403);
}

export async function editContainerDeposit(
  actor: Principal,
  id: string,
  input: { shippingLine?: string; amount?: string; currency?: string; approvedBy?: string; paidOn?: string },
) {
  assertRefund(actor);
  const row = await prisma.containerDeposit.findUnique({ where: { id } });
  if (!row) throw new OfficeError("Deposit not found", 404);
  const proof = await currentProof(row.blId, DEPOSIT_PROOF_SLOT);
  const issues = depositStatusIssues({ answer: "yes", ...input, hasProof: Boolean(proof || row.proofFileId) });
  if (issues.length) throw new OfficeError(issues[0]);
  const paidOn = day(input.paidOn);
  if (!paidOn) throw new OfficeError("Date paid is required");
  const next = depositRecordPatch({
    shippingLine: input.shippingLine || "",
    amount: Number(String(input.amount || "").replace(/,/g, "")),
    currency: input.currency || "",
    approvedBy: input.approvedBy || "",
    paidOn: isoDate(paidOn) || "",
    proofFileId: proof?.storedFileId || row.proofFileId,
  });
  await prisma.containerDeposit.update({
    where: { id: row.id },
    data: { shippingLine: next.shippingLine, amount: next.amount, currency: next.currency, approvedBy: next.approvedBy, paidOn, proofFileId: next.proofFileId },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "ContainerDeposit",
    entityId: row.id,
    blId: row.blId,
    module: "DELIVERY",
    moneyRecord: true,
    summary: `Container deposit edited by ${actor.name}. ${row.currency} ${row.amount} -> ${next.currency} ${next.amount}. Line ${row.shippingLine} -> ${next.shippingLine}. Approved by ${row.approvedBy} -> ${next.approvedBy}`,
    before: { shippingLine: row.shippingLine, amount: Number(row.amount), currency: row.currency, approvedBy: row.approvedBy, paidOn: isoDate(row.paidOn) },
    after: next,
  });
}

export async function markDepositRefunded(
  actor: Principal,
  id: string,
  input: { collectedBy?: string; refundDate?: string; received?: string; shortReason?: string; overNote?: string },
) {
  assertRefund(actor);
  const row = await prisma.containerDeposit.findUnique({ where: { id } });
  if (!row || row.refunded) throw new OfficeError("This deposit is not pending");
  const proof = await currentProof(row.blId, DEPOSIT_REFUND_SLOT);
  const paid = Number(row.amount);
  const issues = refundIssues({ paid, received: input.received || "", collectedBy: input.collectedBy, refundDate: input.refundDate, hasProof: Boolean(proof), shortReason: input.shortReason, overNote: input.overNote });
  if (issues.length) throw new OfficeError(issues[0]);
  const received = money(Number(String(input.received || "").replace(/,/g, "")));
  const refundedOn = day(input.refundDate);
  if (!refundedOn) throw new OfficeError("Refund date is required");
  const short = shortAmount(paid, received);
  const data = {
    refunded: true,
    collectedBy: (input.collectedBy || "").trim(),
    refundedOn,
    amountReceived: received,
    shortReason: short > 0 ? (input.shortReason || "").trim() : null,
    overNote: money(paid - received) < 0 ? (input.overNote || "").trim() : null,
    refundProofId: proof?.storedFileId || null,
    refundedById: actor.id,
    refundedAt: new Date(),
  };
  await prisma.containerDeposit.update({ where: { id: row.id }, data });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "ContainerDeposit",
    entityId: row.id,
    blId: row.blId,
    module: "DELIVERY",
    moneyRecord: true,
    summary: `Deposit refunded by ${actor.name}. Collected by ${data.collectedBy}. Received ${row.currency} ${received} of ${row.currency} ${paid}.${short > 0 ? ` Short ${short}. Reason: ${data.shortReason}.` : ""}${data.overNote ? ` Note: ${data.overNote}.` : ""} blank -> refunded`,
    before: { refunded: false, amountReceived: null, collectedBy: null },
    after: { ...data, refundedOn: isoDate(refundedOn), amountReceived: received },
  });
}

export type DepositListRow = {
  id: string;
  blId: string;
  blNumber: string;
  containerBadge: string;
  client: string;
  consignee: string;
  shippingLine: string;
  containers: string;
  amount: number;
  currency: string;
  approvedBy: string;
  paidOn: string | null;
  enteredBy: string;
  enteredAt: string | null;
  proofId: string;
  proofName: string;
  days: number;
  collectedBy: string;
  refundedOn: string | null;
  amountReceived: number | null;
  short: number;
  shortReason: string;
  overNote: string;
  refundProofId: string;
  refundProofName: string;
  refundedBy: string;
  refundedAt: string | null;
};

export async function listContainerDeposits(user: Principal, refunded: boolean): Promise<DepositListRow[]> {
  if (!canSeeDeposits(user)) return [];
  const access = await officeAccessWhere(user, "any");
  const today = nairobiToday();
  const rows = await prisma.containerDeposit.findMany({
    where: { refunded, bl: access },
    include: {
      bl: { include: { containers: { select: { number: true, size: true, containerType: true } }, consignee: { select: { name: true } } } },
      enteredBy: { select: { name: true } },
      refundedBy: { select: { name: true } },
    },
    orderBy: { paidOn: "asc" },
  });
  const files = rows.length
    ? await prisma.attachment.findMany({
      where: { blId: { in: rows.map((row) => row.blId) }, slotKey: { in: [DEPOSIT_PROOF_SLOT, DEPOSIT_REFUND_SLOT] }, superseded: false, missingNote: null },
      select: { id: true, blId: true, slotKey: true, fileName: true },
      orderBy: { uploadedAt: "desc" },
    })
    : [];
  return rows.map((row) => {
    const proof = files.find((file) => file.blId === row.blId && file.slotKey === DEPOSIT_PROOF_SLOT);
    const refundProof = files.find((file) => file.blId === row.blId && file.slotKey === DEPOSIT_REFUND_SLOT);
    const paidOn = isoDate(row.paidOn);
    const refundedOn = isoDate(row.refundedOn);
    const received = row.amountReceived == null ? null : Number(row.amountReceived);
    return {
      id: row.id,
      blId: row.blId,
      blNumber: row.bl.blNumber,
      containerBadge: containerSummary(row.bl.containers),
      client: clientLabel(row.bl.officeClient, row.bl.officeClientOther),
      consignee: row.bl.consignee.name,
      shippingLine: row.shippingLine,
      containers: row.bl.containers.map((container) => container.number).filter(Boolean).join(", "),
      amount: Number(row.amount),
      currency: row.currency,
      approvedBy: row.approvedBy,
      paidOn,
      enteredBy: row.enteredBy.name,
      enteredAt: row.enteredAt.toISOString(),
      proofId: proof?.id || "",
      proofName: proof?.fileName || "",
      days: daysOutstanding(paidOn, today, refunded ? refundedOn : null),
      collectedBy: row.collectedBy || "",
      refundedOn,
      amountReceived: received,
      short: received == null ? 0 : shortAmount(Number(row.amount), received),
      shortReason: row.shortReason || "",
      overNote: row.overNote || "",
      refundProofId: refundProof?.id || "",
      refundProofName: refundProof?.fileName || "",
      refundedBy: row.refundedBy?.name || "",
      refundedAt: row.refundedAt ? row.refundedAt.toISOString() : null,
    };
  });
}

export async function countDeposits(user: Principal): Promise<{ pending: number; refunded: number }> {
  if (!canSeeDeposits(user)) return { pending: 0, refunded: 0 };
  const access = await officeAccessWhere(user, "any");
  const [pending, refunded] = await Promise.all([
    prisma.containerDeposit.count({ where: { refunded: false, bl: access } }),
    prisma.containerDeposit.count({ where: { refunded: true, bl: access } }),
  ]);
  return { pending, refunded };
}

export async function listDepositGrantRoles(): Promise<{ key: string; name: string; on: boolean }[]> {
  const keys = ["DELIVERY", "ACCOUNTANT", "EMPTY", "UPDATES", "CUSTOMS"];
  const roles = await prisma.role.findMany({ where: { key: { in: keys } }, include: { grants: true } });
  return keys.map((key) => {
    const role = roles.find((item) => item.key === key);
    return { key, name: role?.name || key, on: Boolean(role?.grants.some((grant) => grant.key === DEPOSIT_REFUNDS)) };
  });
}

export async function setDepositRefundGrant(actor: Principal, roleKey: string, enabled: boolean) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can change deposit refunds", 403);
  const role = await prisma.role.findUnique({ where: { key: roleKey } });
  if (!role) throw new OfficeError("Choose a role");
  if (enabled) {
    await prisma.roleGrant.upsert({
      where: { roleId_key: { roleId: role.id, key: DEPOSIT_REFUNDS } },
      update: {},
      create: { roleId: role.id, key: DEPOSIT_REFUNDS },
    });
  } else {
    await prisma.roleGrant.deleteMany({ where: { roleId: role.id, key: DEPOSIT_REFUNDS } });
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Role",
    entityId: role.id,
    module: "ADMIN",
    summary: `deposit_refunds for ${roleKey}: ${enabled ? "granted" : "removed"} by ${actor.name}`,
    before: { deposit_refunds: !enabled },
    after: { deposit_refunds: enabled },
  });
}
