import bcrypt from "bcryptjs";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { officeAccessWhere, viewerPrincipal, visibleFileId } from "@/server/client-access";
import { clockTime, formatNairobiStamp, isoDate, nairobiToday } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { LAST_ADMIN_MESSAGE, OWNER_LOCK_MESSAGE, SUPER_ADMIN_USER_MESSAGE, deactivateRefusal, isAdminRole, isOwnerEmail, isSuperAdmin, ownerMutationRefusal, roleChangeRefusal } from "@/lib/account-guards";
import { ALL_CLIENTS, normalizeClientKey } from "@/lib/client-access";
import { companyEmailIssue, normalizeEmail } from "@/lib/email-policy";
import { TRANSPORT_PAY, can, canEditUpdates, isAdmin, permissionsFor, ROLE_PRESETS, seesDoEntryAlert, type Principal } from "@/lib/permissions";
import { listPendingGateTruckChanges } from "@/server/field-loading";
import { tripStatementLines } from "@/server/transport-store";
import { applyQuotedTransport, assertTransportRateAllowed } from "@/server/transport-rates";
import { specialCargoLabel } from "@/lib/transport-rates";
import { findUserByEmail } from "@/lib/users";
import {
  blWithContainers,
  afterRedo,
  allContainersReturned,
  amountOrZero,
  canModifyLockedMonth,
  chargeLabel,
  clientLabel,
  containerReturned,
  containerSummary,
  dashboardAlerts,
  doInvoiceSlot,
  doStatusIssues,
  telexDaysPending,
  telexFollowUpText,
  matchTelexFollowUp,
  earliestDate,
  shippingLineFromBl,
  emptyClock,
  dangerousTag,
  freeDaysForTypes,
  hasOpenTop,
  normalizeContainerKind,
  plugLabel,
  reeferPlugDays,
  storageClock,
  storageHoldLabel,
  expiryState,
  GUARANTEE_SLOT,
  POP_SLOT,
  eirSlot,
  isDoPayment,
  monthKeyFromDate,
  monthLocked,
  payBlockers,
  previousMonthKey,
  reachesEmptyReturn,
  rejectIssues,
  returnMissing,
  EXTRA_CHARGE_TYPES,
  extraPopSlot,
  showsOnApprovedPayments,
  statementExtra,
  unpaidApprovedExtra,
  doFileStage,
  doRecordTab,
  staysOnDoStatus,
  entryNeedsDo,
  possibleDoublePayment,
  secondNormalPaymentBlock,
  shippingUrgent,
  signupIssues,
  sortByUrgency,
  sortEntryFirst,
  destinationLabel,
  clearanceLabel,
  effectiveClearance,
  normalizeTown,
  statementComplete,
  statementContainerCount,
  destinationChoiceIssue,
  destinationKey,
  listedDestination,
  statementDestination,
  statementIssues,
  transportRateFromTotal,
  transportTotal,
  DEFAULT_USD_TO_KSH,
  sideBySide,
  toKsh,
  type AccountingDraft,
  type AlertItem,
  type CargoChoice,
  type MoneyCurrency,
} from "@/lib/office";
import { amountChangeResetsApproval } from "@/lib/shipping-due";
import { roleReceivesTransportPay } from "@/lib/transport-pay-access";
import { depositStatusIssues } from "@/lib/deposits";
import { applyContainerDeposit } from "@/server/deposits";
import { getSettings } from "@/server/queries";
import { OfficeError } from "@/server/office-store";
import { invoiceCheckData, paymentNeedsInvoiceAck, requireInvoiceCheck } from "@/server/shipping-invoice";
import { invoiceCheckFromPayment } from "@/lib/shipping-invoice";

function day(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = isoDate(value);
  if (!iso) return null;
  return new Date(`${iso}T12:00:00.000Z`);
}

function num(value: { toString(): string } | number | null | undefined): number {
  if (value == null) return 0;
  return Number(value);
}

async function currentSlot(blId: string, slotKey: string) {
  return prisma.attachment.findFirst({ where: { blId, slotKey, superseded: false } });
}

async function audit(actorId: string, blId: string, action: string, summary: string, money = false, change?: { before?: unknown; after?: unknown }) {
  await writeAudit({
    userId: actorId,
    action,
    entity: "BillOfLading",
    entityId: blId,
    blId,
    module: money ? "ACCOUNTS" : "DELIVERY",
    moneyRecord: money,
    summary,
    before: change?.before,
    after: change?.after,
  });
}

const blInclude = {
  consignee: true,
  shippingLine: true,
  containers: { orderBy: { number: "asc" as const }, include: { emptyReturn: true } },
  payments: { orderBy: { createdAt: "asc" as const } },
  doRecord: true,
  accounting: { include: { extras: { orderBy: { sort: "asc" as const } } } },
  attachments: { orderBy: { version: "desc" as const } },
};

type Loaded = Awaited<ReturnType<typeof loadBl>>;

async function loadBl(id: string) {
  return prisma.billOfLading.findFirst({
    where: { OR: [{ id }, { blNumber: id }] },
    include: blInclude,
  });
}

function cargoOf(value: string): CargoChoice {
  return value === "LOOSE" ? "LOOSE" : "CONTAINERIZED";
}

function doPayment(bl: NonNullable<Loaded>) {
  return [...bl.payments].reverse().find((row) => row.kind === "DO" && row.status !== "VOID") ?? null;
}

function earliestMarked(rows: { date: string | null; estimated?: boolean }[]) {
  let best: { date: string; estimated: boolean } | null = null;
  for (const row of rows) {
    if (!row.date) continue;
    if (!best || row.date < best.date) best = { date: row.date, estimated: Boolean(row.estimated) };
  }
  return best;
}

function containerFacts(bl: { gateInDate: Date | null; gateEstimated?: boolean; dischargeDate?: Date | null; dischargeEstimated?: boolean; containers: { dischargeDate: Date | null; dischargeEstimated?: boolean; gatedInDate: Date | null; gateEstimated?: boolean }[] }) {
  const discharges = bl.containers.map((container) => ({ date: isoDate(container.dischargeDate), estimated: container.dischargeEstimated }));
  if (!discharges.some((row) => row.date) && bl.dischargeDate) discharges.push({ date: isoDate(bl.dischargeDate), estimated: bl.dischargeEstimated });
  const gates = bl.containers.map((container) => ({ date: isoDate(container.gatedInDate), estimated: container.gateEstimated }));
  if (!gates.some((row) => row.date)) gates.push({ date: isoDate(bl.gateInDate), estimated: bl.gateEstimated });
  const discharge = earliestMarked(discharges);
  const gate = earliestMarked(gates);
  return {
    discharge: discharge?.date || null,
    dischargeEstimated: Boolean(discharge?.estimated),
    gate: gate?.date || null,
    gateEstimated: Boolean(gate?.estimated),
  };
}

function earliestInstant(dates: (Date | null | undefined)[]): Date | null {
  let best: Date | null = null;
  for (const date of dates) {
    if (!date || Number.isNaN(date.getTime())) continue;
    if (!best || date.getTime() < best.getTime()) best = date;
  }
  return best;
}

const deliverySource = cache(async (userId: string) => {
  const user = await viewerPrincipal(userId);
  const today = nairobiToday();
  if (!user) return { today, rows: [], names: new Map<string, string>() };
  const access = await officeAccessWhere(user, "DELIVERY");
  const [rows, staff] = await Promise.all([
    prisma.billOfLading.findMany({
      where: {
        AND: [
          {
            OR: [
              { gateInDate: { not: null } },
              { dischargeDate: { not: null } },
              { containers: { some: { OR: [{ gatedInDate: { not: null } }, { dischargeDate: { not: null } }] } } },
            ],
          },
          access,
        ],
      },
      include: blInclude,
      orderBy: { gateInDate: "asc" },
    }),
    prisma.user.findMany({ select: { id: true, name: true } }),
  ]);
  return { today, rows, names: new Map(staff.map((person) => [person.id, person.name])) };
});

export async function listDelivery(user: Principal, tab: "fresh" | "approval" | "approved" | "status" | "rejected" | "pending" | "issued" | "open") {
  const key = tab === "pending" ? "fresh" : tab;
  const { today, rows, names } = await deliverySource(user.id);
  const mapped = rows.map((bl) => {
    const payment = doPayment(bl);
    const approved = payment?.status === "APPROVED";
    const doPaid = Boolean(bl.doRecord?.paid);
    const facts = containerFacts(bl);
    const gateIn = facts.gate;
    const issued = Boolean(bl.doRecord?.issued);
    const awaitingAccounts = bl.payments.some((row) => row.status === "PENDING");
    const awaitingPay = bl.payments.some((row) => row.status === "APPROVED" && (row.kind === "DO" ? !doPaid : row.paidAmount == null));
    const hasRejected = bl.payments.some((row) => row.status === "REJECTED");
    const pendingExtra = bl.payments.find((row) => row.status === "PENDING" && (row.additional || row.kind === "EXTRA"));
    const popFiles = bl.attachments.filter((file) => file.slotKey === POP_SLOT && !file.missingNote);
    const popFile = popFiles.reduce<(typeof popFiles)[number] | null>((best, file) => (!best || file.uploadedAt < best.uploadedAt ? file : best), null);
    return {
      id: bl.id,
      blNumber: bl.blNumber,
      containerBadge: containerSummary(bl.containers),
      consigneeName: bl.consignee.name,
      destination: destinationLabel(bl.finalDestinationTown),
      clientLabel: clientLabel(bl.officeClient, bl.officeClientOther),
      clearanceLabel: clearanceLabel(effectiveClearance(bl).station, effectiveClearance(bl).other),
      cargoType: cargoOf(bl.cargoType),
      gateInDate: gateIn,
      gateEstimated: facts.gateEstimated,
      dischargeDate: facts.discharge,
      dischargeEstimated: facts.dischargeEstimated,
      shippingLine: bl.shippingLine?.name || "",
      shippingDerived: bl.shippingLine?.name ? null : shippingLineFromBl(bl.blNumber),
      doPaidAt: bl.doRecord?.paidAt ? isoDate(bl.doRecord.paidAt) : null,
      entryNumber: bl.officeEntryNumber || "",
      entryRegisteredAt: bl.entryRegisteredAt,
      entryAlert: entryNeedsDo({ entryNumber: bl.officeEntryNumber, doPaid: bl.doRecord?.paid }),
      storage: gateIn ? storageClock(gateIn, today, freeDaysForTypes(bl.containers.map((container) => container.containerType), bl.dangerousCargo)) : null,
      hold: storageHoldLabel({ dangerous: bl.dangerousCargo, types: bl.containers.map((container) => container.containerType) }),
      tag: dangerousTag(bl.dangerousCargo, bl.imdgClass),
      openTop: hasOpenTop(bl.containers.map((container) => container.containerType)),
      reefer: bl.containers.some((container) => normalizeContainerKind(container.containerType) === "REEFER"),
      summary: bl.cargoType === "LOOSE" ? "LOOSE CARGO" : `${bl.containers.length} container${bl.containers.length === 1 ? "" : "s"}`,
      containers: bl.containers.map((container) => ({ size: container.size, number: container.number, specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg, dangerousCargo: bl.dangerousCargo }) })),
      issuedByName: bl.doRecord?.issuedByName || "",
      issuedAt: bl.doRecord?.issuedAt ?? null,
      paidByName: bl.doRecord?.paidByName || "",
      paidAt: bl.doRecord?.paidAt ?? null,
      lodged: Boolean(bl.doRecord?.lodged),
      lodgedByName: bl.doRecord?.lodgedByName || "",
      lodgedAt: bl.doRecord?.lodgedAt ?? null,
      telexConfirmed: bl.doRecord?.telexConfirmed ?? null,
      depositNeeded: bl.doRecord?.containerDepositNeeded === true,
      hasDepositProof: bl.attachments.some((file) => file.slotKey === "depositproof" && !file.superseded && !file.missingNote),
      telexBy: bl.doRecord?.telexConfirmedBy || "",
      telexAt: bl.doRecord?.telexAt ?? null,
      doExpiry: isoDate(bl.doRecord?.doExpiry),
      guaranteeExpiry: isoDate(bl.doRecord?.guaranteeExpiry),
      guaranteeNumber: bl.doRecord?.guaranteeNumber || "",
      guaranteeDepot: bl.doRecord?.guaranteeDepot || "",
      dateReceived: isoDate(bl.dateReceived),
      eta: isoDate(bl.eta),
      approvedAmount: payment?.approvedAmount == null ? null : num(payment.approvedAmount),
      reviewedBy: names.get(payment?.reviewedById || "") || "",
      reviewedAt: payment?.reviewedAt ?? null,
      receivedAt: bl.dateReceived,
      etaAt: bl.eta,
      dischargeAt: earliestInstant(bl.containers.map((container) => container.dischargeDate)),
      gateAt: earliestInstant(bl.containers.map((container) => container.gatedInDate)) || bl.gateInDate,
      popAt: popFile?.uploadedAt ?? null,
      popBy: popFile ? names.get(popFile.uploadedById) || "" : "",
      requestedAt: payment?.submittedAt ?? null,
      requestedBy: names.get(payment?.submittedById || "") || "",
      pops: bl.attachments.filter((file) => file.slotKey === POP_SLOT && !file.superseded && !file.missingNote).map((file) => ({ id: file.id, fileName: file.fileName })),
      shippingFiles: bl.attachments.filter((file) => file.slotKey === doInvoiceSlot() && !file.superseded && !file.missingNote).map((file) => ({ id: file.id, fileName: file.fileName })),
      guaranteeFiles: bl.attachments.filter((file) => file.slotKey === GUARANTEE_SLOT && !file.superseded && !file.missingNote).map((file) => ({ id: file.id, fileName: file.fileName })),
      extras: bl.payments.filter((row) => row.kind === "EXTRA").map((row) => ({
        id: row.id,
        label: chargeLabel(row.kind, row.chargeType, row.description),
        amount: num(row.amount),
        currency: row.currency === "USD" ? "USD" : "KSH",
        status: row.status,
        files: bl.attachments.filter((file) => file.slotKey === doInvoiceSlot(row.id) && !file.superseded && !file.missingNote).map((file) => ({ id: file.id, fileName: file.fileName })),
      })),
      unpaidExtras: bl.payments.filter((row) => unpaidApprovedExtra(row)).map((row) => ({
        id: row.id,
        label: chargeLabel(row.kind, row.chargeType, row.description),
        chargeType: row.chargeType,
        amount: num(row.amount),
        currency: row.currency === "USD" ? "USD" : "KSH",
      })),
      status: payment?.status ?? "DRAFT",
      amount: num(payment?.amount),
      currency: (payment?.currency === "USD" ? "USD" : "KSH") as MoneyCurrency,
      urgent: shippingUrgent(gateIn, today, approved),
      approved,
      doPaid,
      issued,
      stage: doFileStage({ status: payment?.status, paid: doPaid }),
      awaitingAccounts,
      awaitingPay,
      hasRejected,
      additional: Boolean(pendingExtra),
      rejectReason: payment?.status === "REJECTED" ? payment.rejectReason || "" : bl.payments.find((row) => row.status === "REJECTED")?.rejectReason || "",
      rejectedBy: names.get((payment?.status === "REJECTED" ? payment.reviewedById : bl.payments.find((row) => row.status === "REJECTED")?.reviewedById) || "") || "",
      rejectedAt: (payment?.status === "REJECTED" ? payment.reviewedAt : bl.payments.find((row) => row.status === "REJECTED")?.reviewedAt) ?? null,
    };
  });
  const ordered = (list: typeof mapped) => sortEntryFirst(key === "fresh" ? sortByUrgency(list) : list);
  if (key === "approval") return { today, rows: ordered(mapped.filter((row) => row.awaitingAccounts && !row.issued)) };
  if (key === "approved") return { today, rows: ordered(mapped.filter((row) => showsOnApprovedPayments({ awaitingPay: row.awaitingPay, issued: row.issued, unpaidExtras: row.unpaidExtras.length }))) };
  if (key === "status") return { today, rows: ordered(mapped.filter((row) => staysOnDoStatus({ doPaid: row.doPaid, issued: row.issued, telexConfirmed: row.telexConfirmed }))) };
  if (key === "issued") return { today, rows: ordered(mapped.filter((row) => doRecordTab({ doPaid: row.doPaid, issued: row.issued }) === "issued")) };
  if (key === "open") return { today, rows: ordered(mapped.filter((row) => !row.issued)) };
  if (key === "rejected") return { today, rows: ordered(mapped.filter((row) => row.hasRejected && !row.issued)) };
  return { today, rows: ordered(mapped.filter((row) => row.stage === "fresh" && !row.awaitingAccounts && !row.issued)) };
}

export async function listTelexPending(user: Principal) {
  const today = nairobiToday();
  const access = await officeAccessWhere(user, "DELIVERY");
  const rows = await prisma.doRecord.findMany({
    where: { telexConfirmed: false, bl: access },
    include: { bl: { include: { consignee: true, shippingLine: true, containers: { select: { size: true, containerType: true } } } }, telexFollowUp: { select: { name: true } } },
    orderBy: { telexNoAt: "asc" },
  });
  const ids = rows.map((row) => row.blId);
  const notes = ids.length
    ? await prisma.auditLog.findMany({ where: { blId: { in: ids }, summary: { startsWith: "Telex:" } }, orderBy: { at: "desc" }, select: { blId: true, summary: true } })
    : [];
  const last = new Map<string, string>();
  for (const note of notes) if (note.blId && !last.has(note.blId)) last.set(note.blId, note.summary);
  return rows.map((row) => ({
    id: row.blId,
    blNumber: row.bl.blNumber,
    containerBadge: containerSummary(row.bl.containers),
    client: clientLabel(row.bl.officeClient, row.bl.officeClientOther),
    consignee: row.bl.consignee.name,
    destination: destinationLabel(row.bl.finalDestinationTown),
    shippingLine: row.bl.shippingLine?.name || "—",
    askedWho: row.telexAskedWho || "—",
    followUp: telexFollowUpText({ name: row.telexFollowUpName, userName: row.telexFollowUp?.name, stored: row.telexFollowUpId }) || "—",
    days: telexDaysPending(row.telexNoAt, today),
    note: last.get(row.blId) || "—",
  }));
}

export async function countTelexPending(user: Principal) {
  const access = await officeAccessWhere(user, "DELIVERY");
  return prisma.doRecord.count({ where: { telexConfirmed: false, bl: access } });
}

export async function countUnseenDoEntryAlerts(user: Principal) {
  if (!seesDoEntryAlert(user)) return 0;
  const [seen, access] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { entryAlertSeenAt: true } }),
    officeAccessWhere(user, "DELIVERY"),
  ]);
  return prisma.billOfLading.count({
    where: {
      AND: [
        { closedAt: null },
        { officeEntryNumber: { not: "" } },
        { entryRegisteredAt: seen?.entryAlertSeenAt ? { gt: seen.entryAlertSeenAt } : { not: null } },
        { NOT: { doRecord: { is: { paid: true } } } },
        access,
      ],
    },
  });
}

export async function markDoEntryAlertsSeen(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { entryAlertSeenAt: new Date() } });
}

export async function getDelivery(user: Principal, id: string) {
  const today = nairobiToday();
  const settings = await getSettings();
  const access = await officeAccessWhere(user, "DELIVERY");
  const bl = await prisma.billOfLading.findFirst({
    where: { AND: [{ OR: [{ id }, { blNumber: id }] }, access] },
    include: blInclude,
  });
  const facts = bl ? containerFacts(bl) : null;
  const gateIn = facts?.gate || null;
  if (!bl || !facts || (!gateIn && !facts.discharge && !isoDate(bl.dischargeDate))) return null;
  const payment = doPayment(bl);
  const approved = payment?.status === "APPROVED";
  const names = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((user) => [user.id, user.name]));
  const files = bl.attachments.map((file) => ({
    id: file.id,
    slotKey: file.slotKey,
    fileName: file.fileName,
    version: file.version,
    superseded: file.superseded,
    missingNote: file.missingNote,
    uploadedBy: names.get(file.uploadedById) ?? "Staff",
    uploadedAt: file.uploadedAt.toISOString(),
  }));
  return {
    id: bl.id,
    blNumber: bl.blNumber,
    containerBadge: containerSummary(bl.containers),
    consigneeName: bl.consignee.name,
    destination: destinationLabel(bl.finalDestinationTown),
    clientLabel: clientLabel(bl.officeClient, bl.officeClientOther),
    clearanceLabel: clearanceLabel(effectiveClearance(bl).station, effectiveClearance(bl).other),
    cargoType: cargoOf(bl.cargoType),
    gateInDate: gateIn,
    entryNumber: bl.officeEntryNumber || "",
    eta: isoDate(bl.eta),
    dateReceived: isoDate(bl.dateReceived),
    summary: bl.cargoType === "LOOSE" ? `${num(bl.looseWeightKg)} KGS · ${num(bl.looseCbm)} CBM` : bl.containers.map((c) => `${c.size} ${c.number}`).join(", "),
    shippingLine: bl.shippingLine?.name || "",
    dischargeDate: facts.discharge,
    containers: bl.containers,
    payment,
    urgent: shippingUrgent(gateIn, today, approved),
    approved,
    fxRate: settings.usdToKsh,
    files,
    extras: bl.payments.filter((row) => row.kind === "EXTRA"),
    doRecord: bl.doRecord,
    doExpiry: isoDate(bl.doRecord?.doExpiry),
    guaranteeExpiry: isoDate(bl.doRecord?.guaranteeExpiry),
    guaranteeState: expiryState(isoDate(bl.doRecord?.guaranteeExpiry), today),
    doState: expiryState(isoDate(bl.doRecord?.doExpiry), today),
    goodsDescription: (bl.goodsDescription || "").trim(),
    dangerousCargo: bl.dangerousCargo,
    imdgClass: bl.imdgClass,
    dangerousConfirmedBy: bl.dangerousConfirmedBy,
    dangerousConfirmedAt: bl.dangerousConfirmedAt ? bl.dangerousConfirmedAt.toISOString() : null,
    tag: dangerousTag(bl.dangerousCargo, bl.imdgClass),
    openTop: hasOpenTop(bl.containers.map((container) => container.containerType)),
    hold: storageHoldLabel({ dangerous: bl.dangerousCargo, types: bl.containers.map((container) => container.containerType) }),
    reefer: bl.containers.some((container) => normalizeContainerKind(container.containerType) === "REEFER"),
    plug: plugLabel(
      reeferPlugDays(isoDate(bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate) || facts.discharge, today),
      isoDate(bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate) || facts.discharge,
      settings.reeferPlugUsd,
    ),
    hasShippingInvoice: files.some((file) => file.slotKey === doInvoiceSlot() && !file.superseded),
    hasGuarantee: files.some((file) => file.slotKey === GUARANTEE_SLOT && !file.superseded),
    paymentBlock: secondNormalPaymentBlock({ openOrPaid: Boolean(bl.doRecord?.paid) || payment?.status === "PENDING" || payment?.status === "APPROVED" }),
    reviewedByName: payment?.reviewedById ? (await prisma.user.findUnique({ where: { id: payment.reviewedById }, select: { name: true } }))?.name || "" : "",
    receivedAt: bl.dateReceived,
    etaAt: bl.eta,
    dischargeAt: earliestInstant(bl.containers.map((container) => container.dischargeDate)),
    gateAt: earliestInstant(bl.containers.map((container) => container.gatedInDate)) || bl.gateInDate,
    popAt: earliestInstant(bl.attachments.filter((file) => file.slotKey === POP_SLOT && !file.missingNote).map((file) => file.uploadedAt)),
    popBy: names.get(bl.attachments.filter((file) => file.slotKey === POP_SLOT && !file.missingNote).sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime())[0]?.uploadedById || "") || "",
    requestedAt: payment?.submittedAt ?? null,
    requestedBy: names.get(payment?.submittedById || "") || "",
  };
}

async function requireFile(actorId: string, blId: string, scope: "any" | "UPDATES" | "DELIVERY" = "any") {
  const actor = await viewerPrincipal(actorId);
  if (!actor || !(await visibleFileId(actor, blId, scope))) throw new OfficeError("BL not found", 404);
}

async function notePayment(paymentId: string, kind: string, actorId: string, note = "") {
  const actor = await viewerPrincipal(actorId);
  await prisma.paymentEvent.create({ data: { paymentId, kind, actorName: actor?.name || "Staff", note } });
}

export async function submitDoPayment(actorId: string, blId: string, amount: number, currency: MoneyCurrency, proceedAnyway = false) {
  await requireFile(actorId, blId, "DELIVERY");
  const bl = await loadBl(blId);
  if (!bl || !containerFacts(bl).gate) throw new OfficeError("Gate in is required before a DO payment");
  const current = doPayment(bl);
  const openOrPaid = Boolean(bl.doRecord?.paid) || bl.payments.some((row) => row.kind === "DO" && (row.status === "PENDING" || row.status === "APPROVED") && row.id !== current?.id);
  const blocked = secondNormalPaymentBlock({ openOrPaid: openOrPaid || current?.status === "PENDING" || current?.status === "APPROVED" || Boolean(bl.doRecord?.paid && current?.kind === "DO") });
  if (current?.status === "PENDING" || current?.status === "APPROVED" || (bl.doRecord?.paid && current)) {
    throw new OfficeError(blocked || "This BL already has a payment request that is open or paid.");
  }
  if (current && amountChangeResetsApproval(current.status, num(current.amount), current.currency, amount, currency)) {
    const check = await requireInvoiceCheck({ blId: bl.id, amount, currency, proceedAnyway });
    await prisma.paymentRequest.update({
      where: { id: current.id },
      data: { amount, currency, status: "PENDING", rejectReason: null, submittedById: actorId, submittedAt: new Date(), reviewedById: null, reviewedAt: null, ...invoiceCheckData(check, actorId, proceedAnyway) },
    });
    await audit(actorId, bl.id, "UPDATE", `Approved shipping amount changed ${current.currency} ${num(current.amount)} -> ${currency} ${amount}. Sent back for approval.`, true, {
      before: { amount: num(current.amount), currency: current.currency, status: current.status },
      after: { amount, currency, status: "PENDING" },
    });
    return;
  }
  if (current?.status === "APPROVED") throw new OfficeError("This DO payment is already with Accounts");
  const hasInvoice = Boolean(await currentSlot(bl.id, doInvoiceSlot()));
  const issues = payBlockers(amount, hasInvoice);
  if (issues.length) throw new OfficeError(issues[0]);
  const check = await requireInvoiceCheck({ blId: bl.id, amount, currency, proceedAnyway });
  const data = {
    kind: "DO",
    chargeType: "SHIPPING",
    amount,
    currency,
    status: "PENDING",
    rejectReason: null,
    submittedById: actorId,
    submittedAt: new Date(),
    ...invoiceCheckData(check, actorId, proceedAnyway),
  };
  const saved = current
    ? await prisma.paymentRequest.update({ where: { id: current.id }, data })
    : await prisma.paymentRequest.create({ data: { blId: bl.id, ...data } });
  if (current?.status === "REJECTED") await notePayment(saved.id, "REDO", actorId, current.rejectReason || "");
  await notePayment(saved.id, "REQUESTED", actorId, `${currency} ${amount}${check.flagged ? `. Invoice check ${check.status}${proceedAnyway ? ". Proceeded anyway" : ""}` : ". Invoice matched"}`);
  await audit(actorId, bl.id, "CREATE", `DO payment requested, ${currency} ${amount}. Invoice check ${check.status}${check.flagged && proceedAnyway ? ". Proceeded anyway" : ""}`, true);
}

export async function setDeliveryShippingLine(actorId: string, blId: string, name: string) {
  await requireFile(actorId, blId, "DELIVERY");
  const actor = await viewerPrincipal(actorId);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, include: { shippingLine: true } });
  if (!bl) throw new OfficeError("BL not found", 404);
  const trimmed = name.trim();
  const found = trimmed ? await prisma.shippingLine.findFirst({ where: { name: { equals: trimmed, mode: "insensitive" } } }) : null;
  const shippingLineId = trimmed ? found?.id ?? (await prisma.shippingLine.create({ data: { name: trimmed } })).id : null;
  if ((bl.shippingLineId || null) === shippingLineId) return;
  await prisma.billOfLading.update({ where: { id: bl.id }, data: { shippingLineId } });
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "DELIVERY",
    summary: `Shipping line for ${bl.blNumber} set by ${actor?.name || "Delivery"}: ${bl.shippingLine?.name || "blank"} -> ${trimmed || "blank"}`,
  });
}

export async function createExtra(actorId: string, blId: string, chargeType: string, description: string, amount: number, currency: MoneyCurrency) {
  await requireFile(actorId, blId, "DELIVERY");
  const bl = await loadBl(blId);
  if (!bl || !containerFacts(bl).gate) throw new OfficeError("Gate in is required");
  if (!EXTRA_CHARGE_TYPES.some((type) => type.key === chargeType)) throw new OfficeError("Choose a charge type");
  if (chargeType === "OTHER" && !description.trim()) throw new OfficeError("Describe the other charge");
  if (!(amount > 0)) throw new OfficeError("Enter the charge amount");
  const created = await prisma.paymentRequest.create({
    data: { blId: bl.id, kind: "EXTRA", chargeType, description: description.trim() || null, amount, currency, status: "DRAFT", additional: true },
  });
  await audit(actorId, bl.id, "CREATE", `Extra charge drafted: ${chargeLabel("EXTRA", chargeType, description)}`, true);
  return created.id;
}

export async function submitExtra(actorId: string, paymentId: string) {
  const payment = await prisma.paymentRequest.findUnique({ where: { id: paymentId } });
  if (!payment || payment.kind !== "EXTRA") throw new OfficeError("Extra charge not found", 404);
  if (payment.status === "PENDING" || payment.status === "APPROVED") throw new OfficeError("This charge is already with Accounts");
  const hasInvoice = Boolean(await currentSlot(payment.blId, doInvoiceSlot(payment.id)));
  const issues = payBlockers(num(payment.amount), hasInvoice);
  if (issues.length) throw new OfficeError(issues[0]);
  await prisma.paymentRequest.update({
    where: { id: payment.id },
    data: { status: "PENDING", additional: true, rejectReason: null, submittedById: actorId, submittedAt: new Date() },
  });
  await notePayment(payment.id, "REQUESTED", actorId, chargeLabel(payment.kind, payment.chargeType, payment.description));
  await audit(actorId, payment.blId, "CREATE", `Additional charge requested: ${chargeLabel(payment.kind, payment.chargeType, payment.description)}`, true);
  return payment.blId;
}

export async function redoPayment(actorId: string, paymentId: string) {
  const payment = await prisma.paymentRequest.findUnique({ where: { id: paymentId } });
  if (!payment) throw new OfficeError("Payment not found", 404);
  if (!afterRedo(payment.status)) throw new OfficeError("Only a rejected payment can be re-done");
  await notePayment(payment.id, "REDO", actorId, payment.rejectReason || "");
  await prisma.paymentRequest.update({
    where: { id: payment.id },
    data: { status: "DRAFT", reviewedById: null, reviewedAt: null },
  });
  await audit(actorId, payment.blId, "UPDATE", `Re-opened rejected ${isDoPayment(payment.kind) ? "DO payment" : chargeLabel(payment.kind, payment.chargeType, payment.description)}. Previous reason kept: ${payment.rejectReason || ""}`);
  return payment.blId;
}

export async function recordDoPaid(actor: { id: string; name: string }, blId: string, paidAmount: number, paidAtRaw: string) {
  await requireFile(actor.id, blId, "DELIVERY");
  const bl = await loadBl(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  const payment = doPayment(bl);
  if (!payment || payment.status !== "APPROVED") throw new OfficeError("Record the payment after Accounts approves it");
  if (bl.doRecord?.paid) throw new OfficeError("This BL is already paid");
  if (!(paidAmount > 0)) throw new OfficeError("Enter the amount paid");
  const pop = await currentSlot(bl.id, POP_SLOT);
  if (!pop) throw new OfficeError("Proof of payment is required");
  // datetime-local is Nairobi wall time. clockTime stores the UTC instant. Do not use new Date(raw).
  const paidAt = clockTime(paidAtRaw);
  if (!paidAt) throw new OfficeError("Paid at is required");
  await prisma.doRecord.upsert({
    where: { blId: bl.id },
    create: { blId: bl.id, paid: true, paidAt, paidByName: actor.name },
    update: { paid: true, paidAt, paidByName: actor.name },
  });
  await prisma.paymentRequest.update({
    where: { id: payment.id },
    data: { paidAmount, paidAt, paidByName: actor.name, approvedAmount: payment.approvedAmount ?? payment.amount },
  });
  await notePayment(payment.id, "PAID", actor.id, `${payment.currency} ${paidAmount}. Proof of payment: /api/attachments/${pop.id} (${pop.fileName})`);
  await audit(actor.id, bl.id, "UPDATE", `DO Paid by ${actor.name}. Requested ${payment.currency} ${num(payment.amount)}. Approved ${payment.currency} ${num(payment.approvedAmount ?? payment.amount)}. Paid ${payment.currency} ${paidAmount}. Proof of payment: /api/attachments/${pop.id} (${pop.fileName})`, true);
}

export async function recordExtraPaid(actor: { id: string; name: string }, paymentId: string, paidAmount: number, paidAtRaw: string) {
  const payment = await prisma.paymentRequest.findUnique({ where: { id: paymentId } });
  if (!payment || payment.kind !== "EXTRA") throw new OfficeError("Extra charge not found", 404);
  await requireFile(actor.id, payment.blId, "DELIVERY");
  if (payment.status !== "APPROVED") throw new OfficeError("Record the payment after Accounts approves it");
  if (payment.paidAmount != null) throw new OfficeError("This extra charge is already paid");
  if (!(paidAmount > 0)) throw new OfficeError("Enter the amount paid");
  const pop = await currentSlot(payment.blId, extraPopSlot(payment.id));
  if (!pop) throw new OfficeError("Proof of payment is required");
  const paidAt = clockTime(paidAtRaw);
  if (!paidAt) throw new OfficeError("Paid at is required");
  await prisma.paymentRequest.update({
    where: { id: payment.id },
    data: { paidAmount, paidAt, paidByName: actor.name, approvedAmount: payment.approvedAmount ?? payment.amount },
  });
  await notePayment(payment.id, "PAID", actor.id, `${payment.currency} ${paidAmount}. Proof of payment: /api/attachments/${pop.id} (${pop.fileName})`);
  await audit(actor.id, payment.blId, "UPDATE", `Extra charge paid by ${actor.name}: ${chargeLabel(payment.kind, payment.chargeType, payment.description)}. Paid ${payment.currency} ${paidAmount}. Proof of payment: /api/attachments/${pop.id} (${pop.fileName})`, true);
  return payment.blId;
}

export async function saveDoStatus(
  actor: { id: string; name: string },
  blId: string,
  input: { paid: boolean; paidAt?: string; lodged: boolean; telex: "yes" | "no" | ""; telexConfirmedBy: string; telexAskedWho?: string; telexFollowUpId?: string; telexFollowUp?: string; issued: boolean; doExpiry: string; guaranteeExpiry: string; guaranteeNumber?: string; guaranteeDepot?: string; depositAnswer?: "yes" | "no" | ""; depositShippingLine?: string; depositAmount?: string; depositCurrency?: string; depositApprovedBy?: string; depositPaidOn?: string },
) {
  await requireFile(actor.id, blId, "DELIVERY");
  const bl = await loadBl(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  if (!bl.doRecord?.paid) throw new OfficeError("D.O status opens after the payment is recorded");
  const hasGuarantee = Boolean(await currentSlot(bl.id, GUARANTEE_SLOT));
  const proof = input.depositAnswer === "yes" ? await currentSlot(bl.id, "depositproof") : null;
  const hasDepositProof = Boolean(proof && !proof.missingNote);
  const issues = doStatusIssues({
    ...input,
    paid: false,
    hasGuarantee,
    hasPop: true,
    paidAt: "",
    previouslyLodged: Boolean(bl.doRecord?.lodged),
    depositNeeded: input.depositAnswer === "yes",
    hasDepositProof,
  });
  if (issues.length) throw new OfficeError(issues[0]);
  if (input.depositAnswer !== undefined) {
    const depositIssues = depositStatusIssues({
      answer: input.depositAnswer === "yes" || input.depositAnswer === "no" ? input.depositAnswer : "",
      shippingLine: input.depositShippingLine,
      amount: input.depositAmount,
      currency: input.depositCurrency,
      approvedBy: input.depositApprovedBy,
      paidOn: input.depositPaidOn,
      hasProof: hasDepositProof,
      requireProof: false,
    });
    if (depositIssues.length) throw new OfficeError(depositIssues[0]);
  }
  const typedFollowUp = (input.telexFollowUp || input.telexFollowUpId || "").trim();
  if (input.telex === "no" && !typedFollowUp) throw new OfficeError("Who is following up is required");
  const followUsers = input.telex === "no" ? await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true } }) : [];
  const followUp = input.telex === "no" ? matchTelexFollowUp(typedFollowUp, followUsers) : { name: "", userId: null };
  const previous = bl.doRecord;
  const now = new Date();
  const keep = (on: boolean, was: boolean, at: Date | null | undefined, name: string | null | undefined) => {
    if (!on) return { at: null, name: null };
    if (!was) return { at: now, name: actor.name };
    return { at: at ?? now, name: name || actor.name };
  };
  const lodged = keep(input.lodged, Boolean(previous?.lodged), previous?.lodgedAt, previous?.lodgedByName);
  const yes = input.telex === "yes";
  const no = input.telex === "no";
  const issued = keep(input.issued && yes, Boolean(previous?.issued), previous?.issuedAt, previous?.issuedByName);
  const confirmedBy = yes ? input.telexConfirmedBy.trim() : "";
  const asked = no ? (input.telexAskedWho || "").trim() : "";
  const data = {
    lodged: input.lodged,
    lodgedAt: lodged.at,
    lodgedByName: lodged.name,
    telexConfirmed: yes ? true : false,
    telexConfirmedBy: yes ? confirmedBy : null,
    telexAt: yes ? (previous?.telexConfirmed === true ? previous?.telexAt ?? now : now) : null,
    telexAskedWho: no ? asked : null,
    telexFollowUpId: no ? followUp.userId : null,
    telexFollowUpName: no ? followUp.name : null,
    telexNoAt: no ? (previous?.telexConfirmed === false ? previous?.telexNoAt ?? now : now) : null,
    issued: Boolean(input.issued && yes),
    issuedAt: issued.at,
    issuedByName: issued.name,
    doExpiry: input.issued && yes ? day(input.doExpiry) : null,
    guaranteeExpiry: input.issued && yes ? day(input.guaranteeExpiry) : previous?.guaranteeExpiry ?? null,
    guaranteeNumber: input.guaranteeNumber?.trim() || previous?.guaranteeNumber || null,
    guaranteeDepot: input.guaranteeDepot?.trim() || previous?.guaranteeDepot || null,
  };
  await prisma.doRecord.upsert({ where: { blId: bl.id }, create: { blId: bl.id, ...data }, update: data });
  if (input.depositAnswer !== undefined) {
    await applyContainerDeposit(actor, bl.id, {
      answer: input.depositAnswer === "yes" || input.depositAnswer === "no" ? input.depositAnswer : "",
      shippingLine: input.depositShippingLine,
      amount: input.depositAmount,
      currency: input.depositCurrency,
      approvedBy: input.depositApprovedBy,
      paidOn: input.depositPaidOn,
      requireProof: false,
    });
  }
  if (yes) {
    await prisma.officeAlert.updateMany({ where: { blId: bl.id, kind: "TELEX_PENDING", status: "OPEN" }, data: { status: "RESOLVED", resolvedAt: now, resolvedById: actor.id } });
  }
  const telexLine = yes
    ? `Telex: YES confirmed by ${confirmedBy}`
    : `Telex: NO, asked ${asked}, follow-up ${followUp.name || "—"} by ${actor.name}`;
  const previousLine = previous?.telexConfirmed === true
    ? `Telex: YES confirmed by ${previous.telexConfirmedBy || ""}`
    : previous?.telexConfirmed === false
      ? `Telex: NO, asked ${previous.telexAskedWho || ""}, follow-up ${previous.telexFollowUpName || previous.telexFollowUpId || ""} by`
      : "";
  const changes: string[] = [];
  if (Boolean(previous?.lodged) !== input.lodged) changes.push(`DO Lodged ${input.lodged ? "ticked" : "cleared"}`);
  if (!previousLine || previous?.telexConfirmed !== data.telexConfirmed || (previous.telexConfirmedBy || "") !== (data.telexConfirmedBy || "") || (previous.telexAskedWho || "") !== (data.telexAskedWho || "") || (previous.telexFollowUpName || previous.telexFollowUpId || "") !== (data.telexFollowUpName || data.telexFollowUpId || "")) changes.push(telexLine);
  if (Boolean(previous?.issued) !== data.issued) changes.push(`DO Issued ${data.issued ? "ticked" : "cleared"}`);
  await audit(actor.id, bl.id, "UPDATE", changes.length ? changes.join("; ") : `DO status saved by ${actor.name}`, false, {
    before: previous,
    after: data,
  });
}

export async function undoDoPaid(actor: Principal, blId: string, reason: string) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can undo DO Paid", 403);
  if (!reason.trim()) throw new OfficeError("A reason is required");
  const bl = await loadBl(blId);
  if (!bl?.doRecord?.paid) throw new OfficeError("This file is not marked DO Paid", 404);
  await prisma.doRecord.update({ where: { blId: bl.id }, data: { paid: false, paidAt: null, paidByName: null } });
  await prisma.paymentRequest.updateMany({ where: { blId: bl.id, kind: "DO" }, data: { paidAmount: null, paidAt: null, paidByName: null } });
  await audit(actor.id, bl.id, "UPDATE", `DO Paid undone by ${actor.name}. Reason: ${reason.trim()}`, true, {
    before: { paid: true, paidAt: bl.doRecord.paidAt, paidByName: bl.doRecord.paidByName },
    after: { paid: false, paidAt: null, paidByName: null, reason: reason.trim() },
  });
}

export async function listApprovals() {
  const settings = await getSettings();
  const rows = await prisma.paymentRequest.findMany({
    where: { status: "PENDING" },
    include: { bl: { include: { consignee: true, containers: { select: { size: true, containerType: true } }, attachments: { where: { superseded: false } } } } },
    orderBy: { submittedAt: "asc" },
  });
  const open = await openPaymentBls();
  return rows.map((row) => {
    const slot = row.kind === "DO" ? doInvoiceSlot() : doInvoiceSlot(row.id);
    const file = row.bl.attachments.find((item) => item.slotKey === slot);
    return {
      id: row.id,
      blId: row.blId,
      blNumber: row.bl.blNumber,
      containerBadge: containerSummary(row.bl.containers),
      clientLabel: clientLabel(row.bl.officeClient, row.bl.officeClientOther),
      label: chargeLabel(row.kind, row.chargeType, row.description),
      additional: row.additional || row.kind === "EXTRA",
      doPayment: isDoPayment(row.kind),
      duplicate: possibleDoublePayment(row.bl.blNumber, row.blId, open.map((item) => ({ ...item, openOrPaid: true }))),
      amount: num(row.amount),
      currency: row.currency,
      ksh: toKsh(num(row.amount), row.currency === "USD" ? "USD" : "KSH", settings.usdToKsh),
      slot,
      fileId: file?.id ?? "",
      fileName: file?.fileName ?? "",
      invoiceCheck: invoiceCheckFromPayment(row),
      invoiceProceedAnyway: row.invoiceProceedAnyway,
    };
  });
}

async function openPaymentBls() {
  return prisma.billOfLading.findMany({
    where: { payments: { some: { kind: "DO", status: { in: ["PENDING", "APPROVED"] } } } },
    select: { id: true, blNumber: true },
  });
}

export async function decidePayment(actorId: string, paymentId: string, decision: "approve" | "reject", reason: string, overrideReason = "", invoiceAck = false) {
  const payment = await prisma.paymentRequest.findUnique({ where: { id: paymentId }, include: { bl: true } });
  if (!payment || payment.status !== "PENDING") throw new OfficeError("This request is not waiting for approval");
  if (decision === "reject") {
    const issues = rejectIssues(reason);
    if (issues.length) throw new OfficeError(issues[0]);
    await prisma.paymentRequest.update({
      where: { id: payment.id },
      data: { status: "REJECTED", approvedAmount: null, rejectReason: reason.trim(), reviewedById: actorId, reviewedAt: new Date() },
    });
    await notePayment(payment.id, "REJECTED", actorId, reason.trim());
    await audit(actorId, payment.blId, "REJECT", `Rejected ${chargeLabel(payment.kind, payment.chargeType, payment.description)}: ${reason.trim()}`, true);
    return;
  }
  const open = await openPaymentBls();
  const duplicate = possibleDoublePayment(payment.bl.blNumber, payment.blId, open.map((row) => ({ ...row, openOrPaid: true })));
  if (duplicate && !payment.duplicateOverrideReason) {
    const actor = await viewerPrincipal(actorId);
    if (!actor || (!isAdmin(actor) && !isSuperAdmin(actor))) throw new OfficeError("Possible double payment. An Admin must approve with a reason.", 403);
    if (!overrideReason.trim()) throw new OfficeError("Possible double payment. Enter a reason to override.");
    await prisma.paymentRequest.update({
      where: { id: payment.id },
      data: { duplicateOverrideReason: overrideReason.trim(), duplicateOverrideById: actorId, duplicateOverrideAt: new Date() },
    });
    await notePayment(payment.id, "DUPLICATE_OVERRIDE", actorId, overrideReason.trim());
    await audit(actorId, payment.blId, "UPDATE", `Possible double payment overridden by ${actor.name}. Reason: ${overrideReason.trim()}`, true);
  }
  if (paymentNeedsInvoiceAck(payment) && !invoiceAck) {
    throw new OfficeError("This payment has a shipping invoice warning. Acknowledge the warning before approval.");
  }
  await prisma.paymentRequest.update({
    where: { id: payment.id },
    data: {
      status: "APPROVED",
      approvedAmount: payment.amount,
      rejectReason: null,
      reviewedById: actorId,
      reviewedAt: new Date(),
      invoiceAckById: paymentNeedsInvoiceAck(payment) ? actorId : payment.invoiceAckById,
      invoiceAckAt: paymentNeedsInvoiceAck(payment) ? new Date() : payment.invoiceAckAt,
    },
  });
  await notePayment(payment.id, "APPROVED", actorId, `${payment.currency} ${num(payment.amount)}`);
  if (payment.kind === "DO") {
    const bl = await prisma.billOfLading.findUnique({ where: { id: payment.blId } });
    await prisma.accountingSheet.upsert({
      where: { blId: payment.blId },
      create: {
        blId: payment.blId,
        shippingAmount: payment.amount,
        shippingCurrency: payment.currency,
      },
      update: { shippingAmount: payment.amount, shippingCurrency: payment.currency },
    });
    if (bl && cargoOf(bl.cargoType) === "CONTAINERIZED") {
      await audit(actorId, payment.blId, "APPROVE", "Approved DO payment. File is on statements and empty return.", true);
    } else {
      await audit(actorId, payment.blId, "APPROVE", "Approved DO payment. Loose cargo skips empty return and is on statements.", true);
    }
  } else {
    await audit(actorId, payment.blId, "APPROVE", `Approved ${chargeLabel(payment.kind, payment.chargeType, payment.description)}`, true);
  }
}

const statementMonthFacts = cache(async () => {
  const [closedRows, bls] = await Promise.all([
    prisma.statementMonth.findMany({ select: { monthKey: true, closedAt: true } }),
    prisma.billOfLading.findMany({
      where: { gateInDate: { not: null }, payments: { some: { kind: "DO", status: "APPROVED" } } },
      select: {
        gateInDate: true,
        accounting: true,
        attachments: { where: { superseded: false, slotKey: "invoice:portCfs" }, select: { id: true } },
      },
    }),
  ]);
  const byMonth = new Map<string, { total: number; complete: number }>();
  for (const bl of bls) {
    const key = monthKeyFromDate(isoDate(bl.gateInDate));
    if (!key) continue;
    const bucket = byMonth.get(key) ?? { total: 0, complete: 0 };
    bucket.total += 1;
    const draft = draftFrom(bl.accounting, "CONTAINERIZED");
    if (statementComplete(draft, { portCfs: bl.attachments.length > 0 })) bucket.complete += 1;
    byMonth.set(key, bucket);
  }
  return { byMonth, closed: new Set(closedRows.filter((row) => row.closedAt).map((row) => row.monthKey)) };
});

async function monthState(monthKey: string) {
  const facts = await statementMonthFacts();
  const bucket = facts.byMonth.get(monthKey) ?? { total: 0, complete: 0 };
  const closed = facts.closed.has(monthKey);
  return { closed, total: bucket.total, complete: bucket.complete, locked: monthLocked({ closed, total: bucket.total, complete: bucket.complete }) };
}

function draftFrom(
  sheet: { portCfs: { toString(): string } | number; shippingAmount: { toString(): string } | number; shippingCurrency: string; kraFacilitation: { toString(): string } | number; operations: { toString(): string } | number; transportation: { toString(): string } | number; transportPerContainer?: { toString(): string } | number | null; containerCount?: number | null; destination: string; extraTransport: { toString(): string } | number; extras?: { description: string; amount: { toString(): string } | number }[] } | null,
  cargo: CargoChoice,
  fxRate = 135,
  town?: string | null,
  recordedCount?: number,
): AccountingDraft {
  const containerCount = statementContainerCount(recordedCount ?? sheet?.containerCount);
  const transportation = num(sheet?.transportation);
  return {
    cargoType: cargo,
    portCfs: num(sheet?.portCfs),
    shippingAmount: num(sheet?.shippingAmount),
    shippingCurrency: sheet?.shippingCurrency === "USD" ? "USD" : "KSH",
    kraFacilitation: num(sheet?.kraFacilitation),
    operations: num(sheet?.operations),
    transportation,
    transportPerContainer: transportRateFromTotal(transportation, containerCount, sheet?.transportPerContainer == null ? null : num(sheet.transportPerContainer)),
    containerCount,
    destination: statementDestination(town, sheet?.destination),
    extraTransport: num(sheet?.extraTransport),
    other: (sheet?.extras ?? []).map((line) => ({ description: line.description, amount: num(line.amount) })),
    fxRate,
  };
}

export async function listStatements(user?: Principal) {
  const today = nairobiToday();
  const settings = await getSettings();
  const access = user ? await officeAccessWhere(user, "any") : {};
  const rows = await prisma.billOfLading.findMany({
    where: { AND: [{ payments: { some: { kind: "DO", status: "APPROVED" } } }, access] },
    include: { ...blInclude },
    orderBy: { gateInDate: "asc" },
  });
  const tripLines = await tripStatementLines(rows.map((bl) => bl.id));
  const mapped = [];
  for (const bl of rows) {
    const payment = doPayment(bl);
    const facts = containerFacts(bl);
    const gateIn = facts.gate || "";
    const monthKey = monthKeyFromDate(gateIn);
    const state = await monthState(monthKey);
    const draft = await applyQuotedTransport(bl.id, draftFrom(bl.accounting, cargoOf(bl.cargoType), settings.usdToKsh, bl.finalDestinationTown, bl.containers.length));
    if (payment) {
      draft.shippingAmount = num(payment.amount);
      draft.shippingCurrency = payment.currency === "USD" ? "USD" : "KSH";
    }
    const attached = { portCfs: bl.attachments.some((file) => file.slotKey === "invoice:portCfs" && !file.superseded) };
    const tripExtras = tripLines.get(bl.id) ?? [];
    const extras = [
      ...tripExtras,
      ...bl.payments
      .filter((row) => statementExtra(row) || (row.kind === "PLUGGING" && num(row.amount) > 0))
      .map((row) => ({
        label: row.kind === "PLUGGING" ? "Plugging charges (CFS/KPA)" : chargeLabel(row.kind, row.chargeType, row.description),
        amount: num(row.amount),
        currency: row.currency === "USD" ? "USD" : "KSH",
        ksh: toKsh(num(row.amount), row.currency === "USD" ? "USD" : "KSH", settings.usdToKsh),
        invoiceRef: row.kind === "PLUGGING" ? bl.attachments.find((file) => file.slotKey === "invoice:plugging" && !file.superseded)?.fileName : undefined,
        sideBySide: row.kind === "PLUGGING" ? sideBySide(num(row.amount), row.currency === "USD" ? "USD" : "KSH", settings.usdToKsh) : undefined,
      })),
    ];
    mapped.push({
      id: bl.id,
      blNumber: bl.blNumber,
      containerBadge: containerSummary(bl.containers),
      containers: bl.containers.map((container) => ({ size: container.size, containerType: container.containerType })),
      goodsDescription: (bl.goodsDescription || "").trim(),
      consigneeName: bl.consignee.name,
      destination: bl.finalDestinationTown || "",
      clientKey: bl.officeClient ?? "",
      clientLabel: clientLabel(bl.officeClient, bl.officeClientOther),
      cargoType: cargoOf(bl.cargoType),
      gateInDate: gateIn,
      vessel: (bl.vessel || "").trim(),
      voyage: (bl.voyage || "").trim(),
      shippingLine: bl.shippingLine?.name || "",
      dischargeDate: facts.discharge,
      monthKey,
      entryNumber: bl.officeEntryNumber || bl.accounting?.entryNumber || "",
      draft,
      complete: statementComplete(draft, attached),
      locked: state.locked,
      extras,
      dateReceived: isoDate(bl.dateReceived),
    });
  }
  return { today, rows: mapped, previousMonth: previousMonthKey(today) };
}

export async function getStatement(id: string, actor: Principal) {
  const loaded = await getDelivery(actor, id);
  if (!loaded?.approved) return null;
  const bl = await loadBl(id);
  if (!bl) return null;
  const settings = await getSettings();
  const payment = doPayment(bl)!;
  const draft = await applyQuotedTransport(bl.id, draftFrom(bl.accounting, cargoOf(bl.cargoType), settings.usdToKsh, bl.finalDestinationTown, bl.containers.length));
  draft.shippingAmount = num(payment.amount);
  draft.shippingCurrency = payment.currency === "USD" ? "USD" : "KSH";
  const monthKey = monthKeyFromDate(containerFacts(bl).gate);
  const state = await monthState(monthKey);
  const locked = state.locked && !canModifyLockedMonth(isAdmin(actor), true);
  return {
    ...loaded,
    draft,
    entryNumber: bl.officeEntryNumber || bl.accounting?.entryNumber || "",
    goodsDescription: (bl.goodsDescription || "").trim(),
    monthKey,
    locked: state.locked,
    canEdit: canModifyLockedMonth(isAdmin(actor), state.locked),
    blocked: locked,
    extras: [...((await tripStatementLines([bl.id])).get(bl.id) ?? []), ...bl.payments.filter((row) => statementExtra(row) || (row.kind === "PLUGGING" && num(row.amount) > 0)).map((row) => ({
      label: row.kind === "PLUGGING" ? "Plugging charges (CFS/KPA)" : chargeLabel(row.kind, row.chargeType, row.description),
      amount: num(row.amount),
      currency: row.currency,
      ksh: toKsh(num(row.amount), row.currency === "USD" ? "USD" : "KSH", settings.usdToKsh),
      invoiceRef: row.kind === "PLUGGING" ? bl.attachments.find((file) => file.slotKey === "invoice:plugging" && !file.superseded)?.fileName : undefined,
      sideBySide: row.kind === "PLUGGING" ? sideBySide(num(row.amount), row.currency === "USD" ? "USD" : "KSH", settings.usdToKsh) : undefined,
    }))],
  };
}

export async function creditsForBls(blIds: string[]) {
  if (blIds.length === 0) return [];
  const rows = await prisma.receiptAllocation.findMany({
    where: { invoice: { blId: { in: blIds } } },
    include: { receipt: true, invoice: { select: { blId: true, bl: { select: { blNumber: true } } } } },
  });
  return rows.map((row) => ({
    blId: row.invoice.blId,
    blNumber: row.invoice.bl.blNumber,
    date: isoDate(row.receipt.receivedAt) ?? "",
    reference: row.receipt.reference || row.receipt.number,
    description: `Payment ${row.receipt.number}`,
    amount: toKsh(Number(row.amount), row.receipt.currency === "USD" ? "USD" : "KSH", Number(row.receipt.fxRate) || DEFAULT_USD_TO_KSH),
  }));
}

export async function saveStatement(actor: Principal, blId: string, raw: Record<string, unknown>) {
  const bl = await loadBl(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  const payment = doPayment(bl);
  if (payment?.status !== "APPROVED") throw new OfficeError("Statements open after the DO payment is approved");
  const monthKey = monthKeyFromDate(containerFacts(bl).gate);
  const state = await monthState(monthKey);
  if (!canModifyLockedMonth(isAdmin(actor), state.locked)) {
    throw new OfficeError("This month is locked. Only an admin can change it.");
  }
  const settings = await getSettings();
  const otherRaw = Array.isArray(raw.other) ? raw.other : [];
  const draft: AccountingDraft = {
    cargoType: cargoOf(bl.cargoType),
    portCfs: amountOrZero(raw.portCfs),
    shippingAmount: num(payment.amount),
    shippingCurrency: payment.currency === "USD" ? "USD" : "KSH",
    kraFacilitation: amountOrZero(raw.kraFacilitation),
    operations: amountOrZero(raw.operations),
    transportation: transportTotal(amountOrZero(raw.transportPerContainer ?? raw.transportation), bl.containers.length),
    transportPerContainer: raw.transportPerContainer == null || raw.transportPerContainer === "" ? transportRateFromTotal(amountOrZero(raw.transportation), bl.containers.length) : amountOrZero(raw.transportPerContainer),
    containerCount: statementContainerCount(bl.containers.length),
    destination: normalizeTown(String(raw.destination ?? "")),
    extraTransport: amountOrZero(raw.extraTransport),
    other: otherRaw.map((line) => {
      const row = line as { description?: string; amount?: unknown };
      return { description: String(row.description ?? ""), amount: amountOrZero(row.amount) };
    }),
    fxRate: settings.usdToKsh,
  };
  const hasCfs = Boolean(await currentSlot(bl.id, "invoice:portCfs"));
  const towns = (await prisma.tripRate.findMany({ where: { active: true }, select: { name: true } })).map((row) => row.name);
  const townProblem = destinationChoiceIssue(draft.destination, towns, bl.finalDestinationTown);
  if (townProblem) throw new OfficeError(townProblem);
  if (bl.finalDestinationTown && destinationKey(bl.finalDestinationTown) === destinationKey(draft.destination)) {
    draft.destination = bl.finalDestinationTown;
  } else {
    draft.destination = normalizeTown(listedDestination(draft.destination, towns) || draft.destination);
  }
  const quoted = await assertTransportRateAllowed(actor, bl.id, draft.destination, draft.transportPerContainer ?? 0);
  if (!quoted.blocked && quoted.perContainer != null && draft.transportPerContainer === quoted.perContainer) {
    draft.transportation = quoted.total;
    draft.transportLabel = quoted.label;
  }
  const issues = statementIssues(draft, { portCfs: hasCfs });
  if (issues.length) throw new OfficeError(issues[0]);
  const extras = draft.other.filter((line) => line.description.trim());
  const entryNumber = (bl.officeEntryNumber || "").trim();
  await prisma.accountingSheet.upsert({
    where: { blId: bl.id },
    create: {
      blId: bl.id,
      portCfs: draft.portCfs,
      shippingAmount: draft.shippingAmount,
      shippingCurrency: draft.shippingCurrency,
      kraFacilitation: draft.kraFacilitation,
      operations: draft.operations,
      transportation: draft.transportation,
      transportPerContainer: draft.transportPerContainer ?? null,
      containerCount: draft.containerCount ?? null,
      destination: draft.destination,
      extraTransport: draft.destination.trim().toUpperCase() === "NAIROBI" ? 0 : draft.extraTransport,
      entryNumber: entryNumber || null,
      extras: { create: extras.map((line, index) => ({ description: line.description.trim(), amount: line.amount, sort: index })) },
    },
    update: {
      portCfs: draft.portCfs,
      shippingAmount: draft.shippingAmount,
      shippingCurrency: draft.shippingCurrency,
      kraFacilitation: draft.kraFacilitation,
      operations: draft.operations,
      transportation: draft.transportation,
      transportPerContainer: draft.transportPerContainer ?? null,
      containerCount: draft.containerCount ?? null,
      destination: draft.destination,
      extraTransport: draft.destination.trim().toUpperCase() === "NAIROBI" ? 0 : draft.extraTransport,
      entryNumber: entryNumber || null,
      extras: { deleteMany: {}, create: extras.map((line, index) => ({ description: line.description.trim(), amount: line.amount, sort: index })) },
    },
  });
  await prisma.billOfLading.update({ where: { id: bl.id }, data: { finalDestinationTown: draft.destination } });
  await audit(actor.id, bl.id, "UPDATE", `Saved statement${entryNumber ? `, entry ${entryNumber}` : ""}`, true);
}

export async function closeMonth(actor: Principal, monthKey: string) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can close a month", 403);
  if (!/^\d{4}-\d{2}$/.test(monthKey)) throw new OfficeError("Choose a month");
  await prisma.statementMonth.upsert({
    where: { monthKey },
    create: { monthKey, closedAt: new Date(), closedById: actor.id },
    update: { closedAt: new Date(), closedById: actor.id },
  });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "StatementMonth", entityId: monthKey, module: "ADMIN", summary: `Closed statement month ${monthKey}` });
}

export async function listEmpty(user: Principal, tab: "open" | "confirmed") {
  const today = nairobiToday();
  const access = await officeAccessWhere(user, "any");
  const rows = await prisma.billOfLading.findMany({
    where: { AND: [{ cargoType: "CONTAINERISED", payments: { some: { kind: "DO", status: "APPROVED" } } }, access] },
    include: blInclude,
    orderBy: { gateInDate: "asc" },
  });
  const mapped = rows.map((bl) => {
    const gateIn = containerFacts(bl).gate;
    const clock = gateIn ? emptyClock(gateIn, today) : { daysSince: 0, daysLeft: 0, detentionDays: 0, due: false, overdue: false };
    const flags = bl.containers.map((container) =>
      containerReturned({
        dateReturned: isoDate(container.emptyReturn?.dateReturned),
        confirmedBy: container.emptyReturn?.confirmedBy,
        hasEir: bl.attachments.some((file) => file.slotKey === eirSlot(container.id) && !file.superseded),
        depot: container.emptyReturn?.depot,
        dropConfirmed: Boolean(container.emptyReturn?.dropConfirmed),
      }),
    );
    return {
      id: bl.id,
      blNumber: bl.blNumber,
      containerBadge: containerSummary(bl.containers),
      consigneeName: bl.consignee.name,
      clientLabel: clientLabel(bl.officeClient, bl.officeClientOther),
      gateInDate: gateIn,
      clock,
      confirmed: allContainersReturned(flags),
      doExpiry: isoDate(bl.doRecord?.doExpiry),
      guaranteeExpiry: isoDate(bl.doRecord?.guaranteeExpiry),
      doState: expiryState(isoDate(bl.doRecord?.doExpiry), today),
      guaranteeState: expiryState(isoDate(bl.doRecord?.guaranteeExpiry), today),
      containers: bl.containers.map((container, index) => ({
        id: container.id,
        number: container.number,
        size: container.size,
        returned: flags[index],
        deadline: isoDate(container.emptyReturn?.deadline) || isoDate(bl.doRecord?.guaranteeExpiry),
        dropConfirmed: Boolean(container.emptyReturn?.dropConfirmed),
        missing: returnMissing({
          dateReturned: isoDate(container.emptyReturn?.dateReturned),
          confirmedBy: container.emptyReturn?.confirmedBy,
          hasEir: bl.attachments.some((file) => file.slotKey === eirSlot(container.id) && !file.superseded),
          depot: container.emptyReturn?.depot,
          dropConfirmed: Boolean(container.emptyReturn?.dropConfirmed),
        }),
      })),
    };
  });
  return { today, rows: mapped.filter((row) => (tab === "confirmed" ? row.confirmed : !row.confirmed)) };
}

export async function saveContainerReturn(
  actorId: string,
  containerId: string,
  input: { dateReturned: string; confirmedBy: string; depot: string; dropConfirmed: boolean; deadline?: string },
) {
  const container = await prisma.container.findUnique({ where: { id: containerId }, include: { emptyReturn: true, bl: { include: { payments: true, containers: true, doRecord: true } } } });
  if (!container) throw new OfficeError("Container not found", 404);
  await requireFile(actorId, container.blId, "any");
  const approved = container.bl.payments.some((row) => row.kind === "DO" && row.status === "APPROVED");
  if (!reachesEmptyReturn(cargoOf(container.bl.cargoType), approved)) throw new OfficeError("This file is not on empty return");
  if (!input.dropConfirmed) throw new OfficeError("Tick drop confirmed");
  if (!input.dateReturned || !input.confirmedBy.trim() || !input.depot.trim()) {
    throw new OfficeError("Date returned, confirmed by and depot name are required");
  }
  const hasEir = Boolean(await currentSlot(container.blId, eirSlot(container.id)));
  if (!hasEir) throw new OfficeError("Interchange (EIR) is required");
  const deadline = container.bl.doRecord?.guaranteeExpiry || null;
  await prisma.containerReturn.upsert({
    where: { containerId },
    create: { containerId, dateReturned: day(input.dateReturned), confirmedBy: input.confirmedBy.trim(), depot: input.depot.trim(), dropConfirmed: true, deadline },
    update: { dateReturned: day(input.dateReturned), confirmedBy: input.confirmedBy.trim(), depot: input.depot.trim(), dropConfirmed: true, deadline },
  });
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "Container",
    entityId: containerId,
    blId: container.blId,
    module: "EMPTY",
    summary: `Drop confirmed for ${container.number} at ${input.depot.trim()} by ${input.confirmedBy.trim()}`,
    before: container.emptyReturn,
    after: { depot: input.depot.trim(), dateReturned: input.dateReturned, confirmedBy: input.confirmedBy.trim(), dropConfirmed: true, deadline: deadline?.toISOString() ?? null },
  });
  return container.blId;
}

export async function dashboardFor(user: Principal): Promise<AlertItem[]> {
  const today = nairobiToday();
  const [updates, delivery, approvals, statements, empties, rejected, expiries, reefers, telexNotes] = await Promise.all([
    prisma.billOfLading.findMany({
      where: {
        eta: { not: null },
        gateInDate: null,
        dischargeDate: null,
        containers: { none: { OR: [{ gatedInDate: { not: null } }, { dischargeDate: { not: null } }] } },
      },
      select: { id: true, blNumber: true, eta: true, containers: { select: { size: true, containerType: true } } },
    }),
    listDelivery(user, "pending"),
    listApprovals(),
    listStatements(user),
    listEmpty(user, "open"),
    listDelivery(user, "rejected"),
    expiryAlerts(),
    prisma.billOfLading.findMany({
      where: { containers: { some: { containerType: "REEFER" } } },
      select: { id: true, blNumber: true, containers: { select: { size: true, containerType: true } }, payments: { where: { kind: "PLUGGING" }, select: { amount: true } } },
    }),
    prisma.officeAlert.findMany({ where: { userId: user.id, kind: "TELEX_PENDING", status: "OPEN" }, take: 20, orderBy: { createdAt: "desc" } }),
  ]);
  const items = dashboardAlerts(user.roleKeys, {
    today,
    urgentPayments: delivery.rows.filter((row) => row.urgent).map((row) => ({ id: row.id, blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber })),
    rejected: rejected.rows.map((row) => ({ id: row.id, blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber })),
    pendingApprovals: approvals.map((row) => ({ id: row.blId, blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber, label: row.label })),
    missingCfs: statements.rows.filter((row) => !row.complete).map((row) => ({ id: row.id, blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber })),
    emptyAlerts: empties.rows
      .filter((row) => row.clock.due || row.clock.overdue || row.containers.some((container) => container.missing.length))
      .map((row) => ({
        id: row.id,
        blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber,
        detail: row.clock.overdue ? `${row.clock.detentionDays} detention day(s)` : row.clock.due ? `${row.clock.daysLeft} day(s) left` : "Return fields are missing",
      })),
    expiryAlerts: expiries,
    pluggingAlerts: reefers
      .filter((bl) => !bl.payments.some((row) => num(row.amount) > 0))
      .map((bl) => ({ id: bl.id, blNumber: blWithContainers(bl.blNumber, bl.containers), detail: "Reefer plugging charge not recorded yet" })),
    incompletePrevious: statements.rows
      .filter((row) => row.monthKey === previousMonthKey(today) && !row.complete)
      .map((row) => ({ id: row.id, blNumber: row.containerBadge ? `${row.blNumber} ${row.containerBadge}` : row.blNumber })),
    etasDue: updates
      .filter((row) => isoDate(row.eta)! <= today)
      .map((row) => ({ id: row.id, blNumber: blWithContainers(row.blNumber, row.containers) })),
  });
  for (const note of telexNotes) {
    items.push({ tone: "amber", title: "Telex pending", detail: note.message, href: note.blId ? `/delivery/${note.blId}?tab=status` : "/delivery?tab=telex" });
  }
  if (isAdmin(user) || isSuperAdmin(user)) {
    const truckChanges = await listPendingGateTruckChanges();
    for (const change of truckChanges) {
      items.push({
        tone: "amber",
        title: "Truck change waiting",
        detail: `${change.currentPlate || "—"} to ${change.requestedPlate}. Requested by ${change.requestedBy.name}. The original truck stays until you approve or reject.`,
        href: "/field-loading?tab=gateout",
      });
    }
  }
  if (can(user, "TRANSPORT", "view") || isAdmin(user) || isSuperAdmin(user)) {
    const special = await prisma.officeAlert.findMany({ where: { module: "TRANSPORT", kind: "SPECIAL_CARGO", status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 20 });
    for (const note of special) {
      items.push({ tone: "amber", title: "Special cargo", detail: note.message, href: note.blId ? `/bls/${note.blId}` : "/transport/alerts" });
    }
  }
  if (isSuperAdmin(user)) {
    const duty = await prisma.officeAlert.findMany({ where: { module: "CUSTOMS", kind: "DUTY_HS_WARNING", status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 20 });
    for (const note of duty) {
      items.push({ tone: "amber", title: "Duty HS warning", detail: note.message.replace(/\s*\[[0-9a-f]{16}\]\s*$/, ""), href: note.blId ? `/bls/${note.blId}` : "/customs" });
    }
  }
  return items;
}

export async function expiryAlerts() {
  const today = nairobiToday();
  const rows = await prisma.billOfLading.findMany({
    where: { doRecord: { isNot: null }, payments: { some: { kind: "DO", status: "APPROVED" } } },
    include: { doRecord: true, containers: { select: { size: true, containerType: true } } },
  });
  return rows.flatMap((bl) => {
    const items: { id: string; blNumber: string; detail: string }[] = [];
    const doState = expiryState(isoDate(bl.doRecord?.doExpiry), today);
    const guarantee = expiryState(isoDate(bl.doRecord?.guaranteeExpiry), today);
    const shown = blWithContainers(bl.blNumber, bl.containers);
    if (doState === "soon" || doState === "overdue") items.push({ id: bl.id, blNumber: shown, detail: `DO expiry ${doState}` });
    if (guarantee === "soon" || guarantee === "overdue") items.push({ id: bl.id, blNumber: shown, detail: `Guarantee expiry ${guarantee}` });
    return items;
  });
}

export async function auditTrail(blId: string, user: Principal) {
  const rows = await prisma.auditLog.findMany({
    where: { blId },
    include: { user: true },
    orderBy: { at: "desc" },
  });
  const seeMoney = isAdmin(user) || user.roleKeys.includes("ACCOUNTANT") || user.roleKeys.includes("DELIVERY");
  return rows
    .filter((row) => seeMoney || !row.moneyRecord)
    .map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      who: row.user?.name ?? "System",
      action: row.action,
      summary: row.summary,
    }));
}

export async function signupAccount(input: { name: string; email: string; password: string; role: string; specify: string; clients?: string[] }) {
  const issues = signupIssues(input.role, input.specify);
  if (issues.length) throw new OfficeError(issues[0]);
  if (input.password.length < 8) throw new OfficeError("Password must be at least 8 characters");
  const email = normalizeEmail(input.email);
  if (!email || !input.name.trim()) throw new OfficeError("Name and email are required");
  if (isOwnerEmail(email)) throw new OfficeError("That email cannot be registered here");
  const domainIssue = companyEmailIssue(email);
  if (domainIssue) throw new OfficeError(domainIssue);
  const existing = await findUserByEmail(email);
  if (existing) throw new OfficeError("That email is already registered");
  const preset = ROLE_PRESETS.find((role) => role.key === input.role);
  if (!preset) throw new OfficeError("Choose a role");
  const role = await prisma.role.upsert({
    where: { key: preset.key },
    update: { name: preset.name, description: preset.description },
    create: { key: preset.key, name: preset.name, description: preset.description, system: true },
  });
  const grants = permissionsFor([preset.key]);
  for (const [moduleKey, permission] of Object.entries(grants)) {
    await prisma.rolePermission.upsert({
      where: { roleId_module: { roleId: role.id, module: moduleKey as never } },
      update: { canView: permission.view, canEdit: permission.edit },
      create: { roleId: role.id, module: moduleKey as never, canView: permission.view, canEdit: permission.edit },
    });
  }
  await grantPresetTransportPay(role);
  const passwordHash = await bcrypt.hash(input.password, 10);
  await prisma.user.create({
    data: {
      email,
      name: input.name.trim(),
      passwordHash,
      active: false,
      requestedRoleKey: input.role,
      requestedRoleOther: input.role === "OTHER" ? input.specify.trim() : null,
      requestedClients: (input.clients || []).map((item) => item.trim().toUpperCase()).filter(Boolean).join(","),
      roles: { create: [{ roleId: role.id }] },
    },
  });
}

export async function listPeople() {
  const users = await prisma.user.findMany({ include: { roles: { include: { role: true } }, clientAssignments: true }, orderBy: { createdAt: "desc" } });
  return users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    active: user.active,
    signupRejectReason: user.signupRejectReason || "",
    roles: user.roles.map((row) => row.role.key),
    updatesEditor: user.updatesEditor,
    ownFleetAllocator: user.ownFleetAllocator,
    sparesManager: user.sparesManager,
    jobCardClerk: user.jobCardClerk,
    alertEmail: user.alertEmail || "",
    requestedRoleOther: user.requestedRoleOther,
    requestedRoleKey: user.requestedRoleKey || "",
    requestedClients: user.requestedClients || "",
    clients: user.clientAssignments.map((row) => ({ module: row.module, clientKey: row.clientKey })),
  }));
}

async function adminCount(): Promise<number> {
  const rows = await prisma.userRole.findMany({ where: { role: { key: "OWNER" } }, select: { userId: true } });
  return new Set(rows.map((row) => row.userId)).size;
}

async function loadAccount(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } }, clientAssignments: true } });
  if (!user) throw new OfficeError("Account not found", 404);
  return user;
}

function assertSuperUser(actor: Principal) {
  if (!isSuperAdmin(actor)) throw new OfficeError(SUPER_ADMIN_USER_MESSAGE, 403);
}

export async function setUpdatesEditor(actor: Principal, userId: string, enabled: boolean) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  if (target.updatesEditor === enabled) return;
  await prisma.user.update({ where: { id: userId }, data: { updatesEditor: enabled } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `${enabled ? "Granted" : "Removed"} Updates editor for ${target.email}. By ${actor.name}.`,
    before: { updatesEditor: target.updatesEditor },
    after: { updatesEditor: enabled },
  });
}

export async function approveAccount(actor: Principal, userId: string, input?: { roles?: string[]; updatesClients?: string[]; deliveryClients?: string[] }) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const requested = (input?.roles || []).map((role) => role.trim()).filter(Boolean);
  if (requested.length) {
    if (isOwnerEmail(target.email) && !requested.includes("OWNER")) throw new OfficeError(OWNER_LOCK_MESSAGE, 403);
    const droppingAdmin = isAdminRole(target.roles.map((row) => row.role.key)) && !requested.some((role) => role === "OWNER" || role === "SUPER_ADMIN");
    if (droppingAdmin && (await adminCount()) <= 1) throw new OfficeError(LAST_ADMIN_MESSAGE, 403);
    await prisma.userRole.deleteMany({ where: { userId } });
    for (const key of requested) {
      const role = await ensurePresetRole(key);
      await prisma.userRole.create({ data: { userId, roleId: role.id } });
    }
  }
  await prisma.user.update({ where: { id: userId }, data: { active: true, requestedClients: null } });
  if (input) await replaceClientAssignments(userId, input.updatesClients || [], input.deliveryClients || []);
  await writeAudit({
    userId: actor.id,
    action: "APPROVE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `Approved ${target.name}. Roles: ${(requested.length ? requested : target.roles.map((row) => row.role.key)).join(", ") || "unchanged"}. Updates clients: ${(input?.updatesClients || []).join(", ") || "none"}. DO clients: ${(input?.deliveryClients || []).join(", ") || "none"}.`,
  });
}

export async function rejectAccount(actor: Principal, userId: string, reason = "") {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const locked = ownerMutationRefusal(target.email);
  if (locked) throw new OfficeError(locked, 403);
  if (target.active) throw new OfficeError("Only a waiting account can be rejected");
  if (!reason.trim()) throw new OfficeError("A reason is required");
  await prisma.user.update({ where: { id: userId }, data: { signupRejectReason: reason.trim(), active: false } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `Rejected signup: ${reason.trim()}`,
    before: { active: target.active, signupRejectReason: target.signupRejectReason },
    after: { active: false, signupRejectReason: reason.trim() },
  });
}

async function fileForDelete(blId: string) {
  return prisma.billOfLading.findFirst({
    where: { OR: [{ id: blId }, { blNumber: blId }] },
    include: { consignee: true, containers: { orderBy: { number: "asc" } }, doRecord: true, payments: true },
  });
}

export async function permanentlyDeleteBill(actor: Principal, blId: string, reason: string) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can delete a record", 403);
  if (!reason.trim()) throw new OfficeError("A reason is required");
  const bl = await fileForDelete(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  const deletedAt = new Date();
  const containerNumbers = bl.containers.map((container) => container.number).join(", ");
  const snapshot = {
    blNumber: bl.blNumber,
    consignee: bl.consignee.name,
    client: clientLabel(bl.officeClient, bl.officeClientOther),
    containers: bl.containers.map((container) => ({ number: container.number, size: container.size })),
    entryNumber: bl.officeEntryNumber,
    entryStation: bl.entryStation,
    goodsDescription: bl.goodsDescription || "Not set",
    payments: bl.payments.map((payment) => ({ id: payment.id, kind: payment.kind, amount: Number(payment.amount), currency: payment.currency, status: payment.status })),
  };
  await prisma.$transaction(async (tx) => {
    await tx.deletedFileLog.create({
      data: {
        blNumber: bl.blNumber,
        consignee: bl.consignee.name,
        client: clientLabel(bl.officeClient, bl.officeClientOther) || "—",
        containerNumbers,
        deletedBy: actor.name,
        deletedAt,
        reason: reason.trim(),
        snapshot,
      },
    });
    await tx.deposit.updateMany({ where: { blId: bl.id }, data: { blId: null } });
    await tx.supplierBill.updateMany({ where: { blId: bl.id }, data: { blId: null } });
    const invoices = await tx.invoice.findMany({ where: { blId: bl.id }, select: { id: true } });
    if (invoices.length) {
      await tx.receiptAllocation.deleteMany({ where: { invoiceId: { in: invoices.map((row) => row.id) } } });
      await tx.invoice.deleteMany({ where: { blId: bl.id } });
    }
    const stored = await tx.attachment.findMany({ where: { blId: bl.id, storedFileId: { not: null } }, select: { storedFileId: true } });
    const storedIds = [...new Set(stored.map((row) => row.storedFileId).filter((id): id is string => Boolean(id)))];
    await tx.billOfLading.delete({ where: { id: bl.id } });
    if (storedIds.length) {
      const stillUsed = await tx.attachment.findMany({ where: { storedFileId: { in: storedIds } }, select: { storedFileId: true } });
      const keep = new Set(stillUsed.map((row) => row.storedFileId));
      const unused = storedIds.filter((id) => !keep.has(id));
      if (unused.length) await tx.storedFile.deleteMany({ where: { id: { in: unused } } });
    }
  });
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "BillOfLading",
    entityId: bl.id,
    module: "ADMIN",
    summary: `Permanently deleted BL ${bl.blNumber} at ${formatNairobiStamp(deletedAt)}. By ${actor.name}. Reason: ${reason.trim()}`,
  });
}

export async function requestBillDeletion(actor: Principal, blId: string, reason: string) {
  if (!canEditUpdates(actor)) throw new OfficeError("Updates is read only for this account", 403);
  if (!(await visibleFileId(actor, blId, "any"))) throw new OfficeError("BL not found", 404);
  if (isSuperAdmin(actor)) throw new OfficeError("A Super Admin deletes the file directly");
  if (!reason.trim()) throw new OfficeError("A reason is required");
  const bl = await fileForDelete(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  const waiting = await prisma.deleteRequest.findFirst({ where: { blId: bl.id, status: "PENDING" } });
  if (waiting) throw new OfficeError("A delete request is already waiting");
  await prisma.deleteRequest.create({
    data: { blId: bl.id, reason: reason.trim(), requestedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: bl.id,
    blId: bl.id,
    module: "ADMIN",
    summary: `Delete requested for BL ${bl.blNumber}. Reason: ${reason.trim()}`,
  });
}

export async function approveBillDeletion(actor: Principal, requestId: string) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can delete a record", 403);
  const request = await prisma.deleteRequest.findUnique({ where: { id: requestId } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This delete request is not waiting", 404);
  await permanentlyDeleteBill(actor, request.blId, request.reason);
}

export async function refuseBillDeletion(actor: Principal, requestId: string, reason: string) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can decide a delete request", 403);
  if (!reason.trim()) throw new OfficeError("A reason is required");
  const request = await prisma.deleteRequest.findUnique({ where: { id: requestId }, include: { bl: true } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This delete request is not waiting", 404);
  await prisma.deleteRequest.update({
    where: { id: request.id },
    data: { status: "REFUSED", decidedById: actor.id, decidedAt: new Date(), refuseReason: reason.trim() },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "BillOfLading",
    entityId: request.blId,
    blId: request.blId,
    module: "ADMIN",
    summary: `Delete request refused for BL ${request.bl.blNumber}. Reason: ${reason.trim()}`,
  });
}

export async function listDeletedFiles() {
  return prisma.deletedFileLog.findMany({ orderBy: { deletedAt: "desc" } });
}

export async function getDeletedFile(id: string) {
  return prisma.deletedFileLog.findUnique({ where: { id } });
}

export async function listDeleteRequests() {
  const rows = await prisma.deleteRequest.findMany({
    where: { status: "PENDING" },
    include: { bl: { include: { consignee: true } } },
    orderBy: { requestedAt: "asc" },
  });
  const people = await prisma.user.findMany({ select: { id: true, name: true } });
  const names = new Map(people.map((person) => [person.id, person.name]));
  return rows.map((row) => ({
    id: row.id,
    blId: row.blId,
    blNumber: row.bl.blNumber,
    consignee: row.bl.consignee.name,
    client: clientLabel(row.bl.officeClient, row.bl.officeClientOther) || "—",
    reason: row.reason,
    requestedBy: names.get(row.requestedById) || "—",
    requestedAt: row.requestedAt,
  }));
}

export function bulkDeleteMode(actor: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"]; updatesEditor?: boolean } | null | undefined): "erase" | "request" | null {
  if (!actor) return null;
  if (isSuperAdmin(actor)) return "erase";
  if (actor.roleKeys?.includes("OWNER") || (actor.permissions && isAdmin(actor as Principal)) || actor.updatesEditor) return "request";
  return null;
}

export async function bulkDeleteFiles(actor: Principal, blIds: string[], confirm: string, reason: string) {
  const mode = bulkDeleteMode(actor);
  const ids = [...new Set(blIds.map((id) => id.trim()).filter(Boolean))];
  if (!mode) throw new OfficeError("Only an admin can delete files from this list", 403);
  if (!ids.length) throw new OfficeError("Select at least one file");
  const files = await prisma.billOfLading.findMany({ where: { id: { in: ids } }, select: { id: true, blNumber: true } });
  if (!files.length) throw new OfficeError("BL not found", 404);
  if (mode === "erase") {
    if (confirm.trim() !== "DELETE") throw new OfficeError("Type DELETE to confirm");
    let deleted = 0;
    for (const file of files) {
      await permanentlyDeleteBill(actor, file.id, reason.trim() || "Bulk delete");
      deleted += 1;
    }
    await writeAudit({
      userId: actor.id,
      action: "DELETE",
      entity: "BillOfLading",
      module: "ADMIN",
      summary: `Permanently deleted ${deleted} file${deleted === 1 ? "" : "s"}: ${files.map((file) => file.blNumber).join(", ")}. By ${actor.name}.`,
    });
    return { mode, count: deleted } as const;
  }
  await prisma.bulkDeleteRequest.create({
    data: {
      blIds: files.map((file) => file.id),
      blNumbers: files.map((file) => file.blNumber).join(", "),
      count: files.length,
      reason: reason.trim(),
      requestedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "BillOfLading",
    module: "ADMIN",
    summary: `Requested deletion of ${files.length} file${files.length === 1 ? "" : "s"}: ${files.map((file) => file.blNumber).join(", ")}. By ${actor.name}.${reason.trim() ? ` Reason: ${reason.trim()}` : ""}`,
  });
  return { mode, count: files.length } as const;
}

export async function listBulkDeleteRequests() {
  const rows = await prisma.bulkDeleteRequest.findMany({ where: { status: "PENDING" }, orderBy: { requestedAt: "asc" } });
  const names = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((user) => [user.id, user.name]));
  return rows.map((row) => ({ ...row, requestedBy: names.get(row.requestedById) || "—" }));
}

export async function decideBulkDelete(actor: Principal, requestId: string, decision: string, note: string) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can decide a delete request", 403);
  const request = await prisma.bulkDeleteRequest.findUnique({ where: { id: requestId } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This delete request is not waiting", 404);
  const ids = Array.isArray(request.blIds) ? request.blIds.filter((id): id is string => typeof id === "string") : [];
  if (decision === "approve") {
    let deleted = 0;
    for (const id of ids) {
      const live = await prisma.billOfLading.findUnique({ where: { id }, select: { id: true } });
      if (!live) continue;
      await permanentlyDeleteBill(actor, id, request.reason || "Bulk delete approved");
      deleted += 1;
    }
    await prisma.bulkDeleteRequest.update({ where: { id: request.id }, data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), decideNote: note.trim() } });
    await writeAudit({
      userId: actor.id,
      action: "DELETE",
      entity: "BillOfLading",
      module: "ADMIN",
      summary: `Approved bulk delete of ${deleted} file${deleted === 1 ? "" : "s"} (${request.blNumbers}). By ${actor.name}.`,
    });
    return deleted;
  }
  if (!note.trim()) throw new OfficeError("A reason is required");
  await prisma.bulkDeleteRequest.update({ where: { id: request.id }, data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decideNote: note.trim() } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "BillOfLading",
    module: "ADMIN",
    summary: `Rejected bulk delete of ${request.count} files (${request.blNumbers}). By ${actor.name}. Reason: ${note.trim()}`,
  });
  return 0;
}

export async function countPendingDeleteRequests() {
  const { countRecordDeleteRequests } = await import("@/server/record-delete");
  const [single, bulk, records] = await Promise.all([
    prisma.deleteRequest.count({ where: { status: "PENDING" } }),
    prisma.bulkDeleteRequest.count({ where: { status: "PENDING" } }),
    countRecordDeleteRequests(),
  ]);
  return single + bulk + records;
}

export async function pendingDeleteBlIds() {
  const rows = await prisma.deleteRequest.findMany({ where: { status: "PENDING" }, select: { blId: true } });
  return rows.map((row) => row.blId);
}

export async function savePluggingCharge(actorId: string, blId: string, amount: number, currency: "USD" | "KSH") {
  await requireFile(actorId, blId, "any");
  if (!(amount > 0)) throw new OfficeError("Enter the plugging charge amount");
  const bl = await loadBl(blId);
  if (!bl) throw new OfficeError("BL not found", 404);
  const reefer = bl.containers.some((container) => container.containerType === "REEFER");
  if (!reefer) throw new OfficeError("Plugging charges are only for reefer containers");
  const current = bl.payments.find((row) => row.kind === "PLUGGING");
  const data = { kind: "PLUGGING", chargeType: "PLUGGING", description: "Plugging charges (CFS/KPA)", amount, currency, status: "RECORDED" };
  if (current) await prisma.paymentRequest.update({ where: { id: current.id }, data });
  else await prisma.paymentRequest.create({ data: { blId: bl.id, ...data } });
  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
  await audit(actorId, bl.id, "UPDATE", `Plugging charges (CFS/KPA) recorded by ${actor?.name || "Accounts"}: ${currency} ${amount}`, true, {
    before: current ? { amount: num(current.amount), currency: current.currency } : null,
    after: { amount, currency },
  });
}

export async function blDeleteRequested(blId: string) {
  const row = await prisma.deleteRequest.findFirst({ where: { blId, status: "PENDING" }, select: { id: true } });
  return Boolean(row);
}

export async function deactivateAccount(actor: Principal, userId: string) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const refusal = deactivateRefusal({
    targetEmail: target.email,
    targetRoleKeys: target.roles.map((row) => row.role.key),
    adminCount: await adminCount(),
  });
  if (refusal) throw new OfficeError(refusal, 403);
  await prisma.user.update({ where: { id: userId }, data: { active: false } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, module: "ADMIN", summary: "Deactivated an account" });
}

export async function changeAccountEmail(actor: Principal, userId: string, nextEmail: string) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const locked = ownerMutationRefusal(target.email);
  if (locked) throw new OfficeError(locked, 403);
  const email = normalizeEmail(nextEmail);
  const domainIssue = companyEmailIssue(email);
  if (domainIssue) throw new OfficeError(domainIssue);
  await prisma.user.update({ where: { id: userId }, data: { email } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, module: "ADMIN", summary: "Changed an account email" });
}

async function grantPresetTransportPay(role: { id: string; key: string; name: string }) {
  if (!roleReceivesTransportPay(role)) return;
  await prisma.roleGrant.upsert({
    where: { roleId_key: { roleId: role.id, key: TRANSPORT_PAY } },
    update: {},
    create: { roleId: role.id, key: TRANSPORT_PAY },
  });
}

async function ensurePresetRole(roleKey: string) {
  const preset = ROLE_PRESETS.find((role) => role.key === roleKey);
  if (!preset) throw new OfficeError("Choose a role");
  const role = await prisma.role.upsert({
    where: { key: preset.key },
    update: { name: preset.name, description: preset.description },
    create: { key: preset.key, name: preset.name, description: preset.description, system: true },
  });
  const grants = permissionsFor([preset.key]);
  for (const [moduleKey, permission] of Object.entries(grants)) {
    await prisma.rolePermission.upsert({
      where: { roleId_module: { roleId: role.id, module: moduleKey as never } },
      update: { canView: permission.view, canEdit: permission.edit },
      create: { roleId: role.id, module: moduleKey as never, canView: permission.view, canEdit: permission.edit },
    });
  }
  await grantPresetTransportPay(role);
  return role;
}

export async function ensureOfficeRoles() {
  for (const preset of ROLE_PRESETS) {
    await ensurePresetRole(preset.key);
  }
}

async function replaceClientAssignments(userId: string, updates: string[], delivery: string[], customs?: string[]) {
  const kept = customs ?? (await prisma.clientAssignment.findMany({ where: { userId, module: "CUSTOMS" }, select: { clientKey: true } })).map((row) => row.clientKey);
  const rows = [
    ...updates.map((key) => ({ userId, module: "UPDATES", clientKey: normalizeClientKey(key) })),
    ...delivery.map((key) => ({ userId, module: "DELIVERY", clientKey: normalizeClientKey(key) })),
    ...kept.map((key) => ({ userId, module: "CUSTOMS", clientKey: normalizeClientKey(key) })),
  ].filter((row) => row.clientKey);
  await prisma.clientAssignment.deleteMany({ where: { userId } });
  if (rows.length) await prisma.clientAssignment.createMany({ data: rows });
}

export async function addUserRole(actor: Principal, userId: string, roleKey: string) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const role = await ensurePresetRole(roleKey);
  const before = target.roles.map((row) => row.role.key);
  if (before.includes(roleKey)) throw new OfficeError(`${target.name} already has this role`);
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId, roleId: role.id } },
    update: {},
    create: { userId, roleId: role.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `Added role ${roleKey} for ${target.name}. ${before.join(", ") || "none"} -> ${[...new Set([...before, roleKey])].join(", ")}`,
  });
}

export async function removeUserRole(actor: Principal, userId: string, roleKey: string) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const keys = target.roles.map((row) => row.role.key);
  if (isOwnerEmail(target.email) && roleKey === "OWNER") throw new OfficeError(OWNER_LOCK_MESSAGE, 403);
  const next = keys.filter((key) => key !== roleKey);
  if (isAdminRole(keys) && !isAdminRole(next) && (await adminCount()) <= 1) throw new OfficeError(LAST_ADMIN_MESSAGE, 403);
  const role = await prisma.role.findUnique({ where: { key: roleKey } });
  if (!role) throw new OfficeError("Choose a role");
  await prisma.userRole.deleteMany({ where: { userId, roleId: role.id } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `Removed role ${roleKey} from ${target.name}. ${keys.join(", ") || "none"} -> ${next.join(", ") || "none"}`,
  });
}

export async function setClientAssignments(actor: Principal, userId: string, updates: string[], delivery: string[], customs?: string[]) {
  assertSuperUser(actor);
  const target = await loadAccount(userId);
  const before = target.clientAssignments.map((row) => `${row.module}:${row.clientKey}`).join(", ");
  await replaceClientAssignments(userId, updates, delivery, customs);
  const customsKeys = customs ?? target.clientAssignments.filter((row) => row.module === "CUSTOMS").map((row) => row.clientKey);
  const after = [...updates.map((key) => `UPDATES:${normalizeClientKey(key)}`), ...delivery.map((key) => `DELIVERY:${normalizeClientKey(key)}`), ...customsKeys.map((key) => `CUSTOMS:${normalizeClientKey(key)}`)].join(", ");
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `Client assignment for ${target.name}. ${before || "none"} -> ${after || "none"}`,
  });
}

export async function reassignClients(actor: Principal, fromId: string, toId: string) {
  assertSuperUser(actor);
  if (!fromId || !toId || fromId === toId) throw new OfficeError("Choose a different person");
  const [from, to] = await Promise.all([loadAccount(fromId), loadAccount(toId)]);
  if (!from.clientAssignments.length) throw new OfficeError("That account has no clients to reassign");
  const moved = from.clientAssignments.map((row) => `${row.module}:${row.clientKey}`);
  for (const row of from.clientAssignments) {
    await prisma.clientAssignment.deleteMany({ where: { userId: toId, module: row.module, clientKey: row.clientKey } });
    await prisma.clientAssignment.update({ where: { id: row.id }, data: { userId: toId } });
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: fromId,
    module: "ADMIN",
    summary: `Reassigned clients from ${from.name} to ${to.name}: ${moved.join(", ")}`,
  });
}

export async function changeRole(actor: Principal, userId: string, roleKey: string) {
  assertSuperUser(actor);
  const preset = ROLE_PRESETS.find((role) => role.key === roleKey);
  if (!preset) throw new OfficeError("Choose a role");
  const target = await loadAccount(userId);
  const refusal = roleChangeRefusal({
    targetEmail: target.email,
    targetRoleKeys: target.roles.map((row) => row.role.key),
    nextRole: roleKey,
    adminCount: await adminCount(),
  });
  if (refusal) throw new OfficeError(refusal, 403);
  const role = await prisma.role.upsert({
    where: { key: preset.key },
    update: { name: preset.name, description: preset.description },
    create: { key: preset.key, name: preset.name, description: preset.description, system: true },
  });
  const grants = permissionsFor([preset.key]);
  for (const [moduleKey, permission] of Object.entries(grants)) {
    await prisma.rolePermission.upsert({
      where: { roleId_module: { roleId: role.id, module: moduleKey as never } },
      update: { canView: permission.view, canEdit: permission.edit },
      create: { roleId: role.id, module: moduleKey as never, canView: permission.view, canEdit: permission.edit },
    });
  }
  await grantPresetTransportPay(role);
  await prisma.userRole.deleteMany({ where: { userId } });
  await prisma.userRole.create({ data: { userId, roleId: role.id } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "User", entityId: userId, module: "ADMIN", summary: `Changed role to ${preset.name}` });
}
