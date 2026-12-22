import { prisma } from "@/lib/prisma";
import { formatDisplayDate, formatNairobiStamp, isoDate, nairobiToday } from "@/lib/dates";
import { POP_SLOT, amountMismatch, chargeLabel, clientLabel, containerSummary, dangerousTag, extraPopSlot, hasOpenTop, normalizeContainerKind, plugLabel, reeferPlugDays, showsInProcessedPayments } from "@/lib/office";
import { can, isAdmin, type Principal } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { dueSettlement, dueTotals, nextScdNumber, pickDueLines, shippingClearedLines, shippingDueLines, type DueChargeInput, type DueLine } from "@/lib/shipping-due";
import { shippingDuePdf } from "@/lib/shipping-due-pdf";
import { getSettings } from "@/server/queries";
import { OfficeError } from "@/server/office-store";

export function canSeeShippingDue(user: Principal | null | undefined): boolean {
  return can(user, "ACCOUNTS", "view") || isAdmin(user) || isSuperAdmin(user);
}

/** Accounts, the Delivery Order desk, and admins can tick rows and print. */
export function canPrintShippingDue(user: Principal | null | undefined): boolean {
  return canSeeShippingDue(user) || can(user, "DELIVERY", "view");
}

function money(value: { toString(): string } | number | null | undefined): number {
  if (value == null) return 0;
  return Number(value);
}

export async function listShippingDue(onDate: string | null): Promise<{ lines: DueLine[]; cleared: DueLine[]; rate: number; rateOn: string }> {
  const settings = await getSettings();
  const rate = settings.usdToKsh > 0 ? settings.usdToKsh : 135;
  const rateOn = settings.usdRateOn || nairobiToday();
  const rows = await prisma.paymentRequest.findMany({
    where: { status: "APPROVED", OR: [{ kind: "DO" }, { chargeType: "SHIPPING" }, { kind: "EXTRA" }] },
    include: {
      bl: {
        include: {
          consignee: true,
          shippingLine: true,
          containers: true,
          doRecord: true,
          attachments: { where: { superseded: false, OR: [{ slotKey: POP_SLOT }, { slotKey: { startsWith: "do:pop:" } }] } },
        },
      },
    },
  });
  const reviewers = await prisma.user.findMany({ select: { id: true, name: true } });
  const names = new Map(reviewers.map((user) => [user.id, user.name]));
  const charges: DueChargeInput[] = rows.map((row) => ({
    id: row.id,
    blId: row.blId,
    consignee: row.bl.consignee.name,
    client: clientLabel(row.bl.officeClient, row.bl.officeClientOther) || "—",
    blNumber: row.bl.blNumber,
    containerBadge: containerSummary(row.bl.containers),
    goods: [
      (row.bl.goodsDescription || "").trim() || "Not set",
      dangerousTag(row.bl.dangerousCargo, row.bl.imdgClass) || "",
      hasOpenTop(row.bl.containers.map((container) => container.containerType)) ? "OPEN TOP" : "",
      row.bl.containers.some((container) => normalizeContainerKind(container.containerType) === "REEFER")
        ? plugLabel(
            reeferPlugDays(isoDate(row.bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate), nairobiToday()),
            isoDate(row.bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate),
            settings.reeferPlugUsd,
          ) || "REEFER"
        : "",
    ].filter(Boolean).join(" · "),
    shippingLine: row.bl.shippingLine?.name || "—",
    containers: row.bl.containers.map((container) => ({ size: container.size, number: container.number })),
    charge: row.kind === "EXTRA" ? `ADDITIONAL · ${chargeLabel(row.kind, row.chargeType, row.description)}` : chargeLabel(row.kind, row.chargeType, row.description),
    kind: row.kind,
    chargeType: row.chargeType,
    description: row.description || "",
    approvedBy: names.get(row.reviewedById || "") || "—",
    approvedAt: (row.reviewedAt ?? row.updatedAt).toISOString(),
    currency: row.currency === "USD" ? "USD" : "KSH",
    amount: money(row.amount),
    ...(() => {
      const extra = row.kind === "EXTRA";
      const pop = row.bl.attachments.find((file) => file.slotKey === (extra ? extraPopSlot(row.id) : POP_SLOT) && !file.missingNote);
      const settled = dueSettlement({
        kind: row.kind,
        paidAmount: row.paidAmount == null ? null : money(row.paidAmount),
        shippingPaid: Boolean(row.bl.doRecord?.paid),
        ownPop: Boolean(pop),
        shippingPop: Boolean(pop),
      });
      return {
        doPaid: settled.doPaid,
        popAttached: settled.popAttached,
        paidAt: extra ? (row.paidAt ? formatNairobiStamp(row.paidAt) : "") : row.bl.doRecord?.paidAt ? formatNairobiStamp(row.bl.doRecord.paidAt) : "",
        paidBy: extra ? row.paidByName || "" : row.bl.doRecord?.paidByName || "",
        popId: pop?.id || "",
        popName: pop?.fileName || "",
      };
    })(),
    entryNumber: row.bl.officeEntryNumber || "",
    entryRegisteredAt: row.bl.entryRegisteredAt,
  }));
  return { lines: shippingDueLines(charges, onDate, rate), cleared: shippingClearedLines(charges, rate), rate, rateOn };
}

export async function listProcessedPayments() {
  const rows = await prisma.paymentRequest.findMany({
    where: { NOT: { status: "VOID" }, OR: [{ kind: "DO", bl: { doRecord: { is: { paid: true } } } }, { paidAmount: { not: null } }] },
    include: { bl: { include: { consignee: true, containers: { select: { size: true, containerType: true } }, doRecord: true, attachments: { where: { superseded: false } } } } },
    orderBy: { paidAt: "desc" },
  });
  return rows.flatMap((row) => {
    const slot = row.kind === "DO" ? POP_SLOT : extraPopSlot(row.id);
    const pop = row.bl.attachments.find((file) => file.slotKey === slot && !file.missingNote);
    if (!showsInProcessedPayments({
      status: row.status,
      kind: row.kind,
      paidAmount: row.paidAmount == null ? null : Number(row.paidAmount),
      popAttached: Boolean(pop),
      shippingPaid: Boolean(row.bl.doRecord?.paid),
    }) || !pop) return [];
    const requested = Number(row.amount);
    const approved = Number(row.approvedAmount ?? row.amount);
    const paid = Number(row.paidAmount ?? row.amount);
    const gap = amountMismatch(approved, paid);
    return [{
      id: row.id,
      blNumber: row.bl.blNumber,
      containerBadge: containerSummary(row.bl.containers),
      consignee: row.bl.consignee.name,
      client: clientLabel(row.bl.officeClient, row.bl.officeClientOther) || "—",
      additional: row.additional || row.kind === "EXTRA",
      kind: row.kind,
      chargeType: row.chargeType,
      description: row.description || "",
      label: row.kind === "EXTRA" ? `ADDITIONAL · ${chargeLabel(row.kind, row.chargeType, row.description)}` : chargeLabel(row.kind, row.chargeType, row.description),
      currency: row.currency,
      requested,
      approved,
      paid,
      mismatch: gap.mismatch,
      difference: gap.difference,
      popId: pop.id,
      popName: pop.fileName,
      paidAt: row.paidAt || row.bl.doRecord?.paidAt || null,
      paidBy: row.paidByName || row.bl.doRecord?.paidByName || "",
    }];
  });
}

export async function printShippingDue(actor: Principal, onDate: string | null, selectedIds?: string[] | null): Promise<{ pdf: Buffer; number: string }> {
  if (!canPrintShippingDue(actor)) throw new OfficeError("You cannot print this report", 403);
  const { lines: waiting, rate, rateOn } = await listShippingDue(onDate);
  const lines = selectedIds ? pickDueLines(waiting, selectedIds) : waiting;
  if (selectedIds && lines.length === 0) throw new OfficeError("Select at least one charge that is still waiting to be paid", 400);
  const totals = dueTotals(lines);
  const year = Number(nairobiToday().slice(0, 4));
  const existing = await prisma.shippingDuePrintout.findMany({ where: { number: { startsWith: `SCD-${year}-` } }, select: { number: true } });
  const number = nextScdNumber(year, existing.map((row) => row.number));
  const printedAt = new Date();
  const snapshot = lines.map((line) => ({
    id: line.id,
    blNumber: line.blNumber,
    consignee: line.consignee,
    usd: line.usd,
    ksh: line.ksh,
    flag: line.flag,
  }));
  await prisma.shippingDuePrintout.create({
    data: {
      number,
      printedById: actor.id,
      fxRate: rate,
      fxRateOn: rateOn,
      totalUsd: totals.usd,
      totalKsh: totals.ksh,
      itemIds: lines.map((line) => line.id),
      snapshot,
    },
  });
  const printedLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" }).format(printedAt);
  const pdf = await shippingDuePdf({
    number,
    printedAt: printedLabel,
    printedBy: actor.name,
    fxRate: rate,
    fxRateOn: rateOn,
    lines,
    totalUsd: totals.usd,
    totalKsh: totals.ksh,
    subtitle: selectedIds ? `Selected for payment - ${formatDisplayDate(nairobiToday())}` : undefined,
  });
  return { pdf, number };
}
