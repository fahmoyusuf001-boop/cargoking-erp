import { isSuperAdmin } from "@/lib/account-guards";
import { nairobiToday } from "@/lib/dates";
import {
  canApproveSparePrice,
  canApproveSpares,
  canHandOverSpareJobPart,
  canProposeSparePrice,
  canReceiveSpares,
  canSeeSpares,
  canUseSparesAccounts,
  canUseTyresTab,
  canWorkSpareJobCard,
  isAdmin,
  type Principal,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  spareApprovalsBadge,
  spareCreditWaitsOn,
  spareJobCardWaitsOn,
  spareOverdueCount,
  spareTabBadgeMap,
  spareTyreAlertOpen,
  type SpareTabBadges,
} from "@/lib/spares-badges";
import { countSparePartsNeedingPrice } from "@/server/spares";

function issueTotal(lines: { qty: number; unitPriceKes: number }[]): number {
  return lines.reduce((sum, line) => sum + line.qty * (line.unitPriceKes || 0), 0);
}

/** One batched read per page render. A failure returns no badges so the page still opens. */
export async function spareTabBadges(user: Principal): Promise<SpareTabBadges> {
  if (!canSeeSpares(user)) return {};
  try {
    const wantsOrders = canReceiveSpares(user) || canApproveSpares(user);
    const wantsApprovals = canApproveSpares(user);
    const wantsJobs = canWorkSpareJobCard(user);
    const wantsHandover = canHandOverSpareJobPart(user);
    const wantsCredit = canApproveSpares(user);
    const wantsOverdue = canApproveSpares(user) || canUseSparesAccounts(user);
    const wantsInvoices = canReceiveSpares(user) || canApproveSpares(user) || canUseSparesAccounts(user);
    const wantsTyres = canUseTyresTab(user) && (canApproveSpares(user) || isAdmin(user) || isSuperAdmin(user));
    const wantsPrices = canProposeSparePrice(user) || canApproveSparePrice(user);
    const wantsDeletes = isSuperAdmin(user);

    const [
      openOrders,
      pendingIssues,
      pendingCounts,
      creditRows,
      overdueRows,
      handoverLines,
      awaitingPayment,
      openCards,
      pendingPrices,
      needPrice,
      pendingDeletes,
      pendingJobChanges,
      paperWaiting,
      noOldPartWaiting,
      tyreAlerts,
    ] = await Promise.all([
      wantsOrders ? prisma.sparePurchaseOrder.count({ where: { status: { in: ["ORDERED", "PARTIAL"] }, deletedAt: null } }) : Promise.resolve(0),
      wantsApprovals ? prisma.spareIssue.count({ where: { status: "PENDING", deletedAt: null } }) : Promise.resolve(0),
      wantsApprovals ? prisma.spareStockCount.count({ where: { status: "PENDING", deletedAt: null } }) : Promise.resolve(0),
      wantsCredit ? prisma.spareIssue.findMany({
        where: { kind: "SALE", invoiceStatus: "CREDIT_PENDING", deletedAt: null },
        select: { outsideTruck: true },
      }) : Promise.resolve([]),
      wantsOverdue ? prisma.spareIssue.findMany({
        where: { kind: "SALE", payMode: "CREDIT", invoiceStatus: "INVOICED", deletedAt: null },
        select: { payMode: true, invoiceStatus: true, dueDate: true, paidKes: true, lines: { select: { qty: true, unitPriceKes: true } } },
      }) : Promise.resolve([]),
      wantsHandover ? prisma.spareIssueLine.count({
        where: { handedOverAt: null, issue: { status: "APPROVED", deletedAt: null, jobCardId: { not: null } } },
      }) : Promise.resolve(0),
      wantsInvoices ? prisma.spareIssue.count({
        where: { kind: "SALE", status: "APPROVED", invoiceStatus: "AWAITING_PAYMENT", deletedAt: null },
      }) : Promise.resolve(0),
      wantsJobs ? prisma.spareJobCard.findMany({
        where: { status: "OPEN", deletedAt: null },
        select: {
          status: true,
          findings: true,
          workDone: true,
          noPartsNeeded: true,
          partsDone: true,
          jobType: true,
          signatures: { select: { role: true, paper: true, paperConfirmed: true, signerName: true } },
          issues: { select: { status: true, lines: { select: { oldPartReturned: true, oldPartQty: true, noOldPart: true, noOldPartReason: true, noOldPartApproved: true } } } },
        },
      }) : Promise.resolve([]),
      canApproveSparePrice(user) ? prisma.sparePart.count({ where: { pendingSellPriceKes: { not: null }, deletedAt: null } }) : Promise.resolve(0),
      wantsPrices && !canApproveSparePrice(user) ? countSparePartsNeedingPrice() : Promise.resolve(0),
      wantsDeletes ? prisma.spareDeleteRequest.count({ where: { status: "PENDING" } }) : Promise.resolve(0),
      wantsDeletes ? prisma.spareJobChangeRequest.count({ where: { status: "PENDING" } }) : Promise.resolve(0),
      wantsApprovals ? prisma.spareJobCard.count({
        where: { status: "OPEN", deletedAt: null, signatures: { some: { paper: true, paperConfirmed: false } } },
      }) : Promise.resolve(0),
      wantsApprovals ? prisma.spareIssueLine.count({
        where: {
          noOldPart: true,
          noOldPartApproved: false,
          issue: { deletedAt: null, status: { notIn: ["PENDING", "REJECTED"] } },
        },
      }) : Promise.resolve(0),
      wantsTyres ? prisma.truckInspectionAlert.findMany({
        where: { status: "OPEN" },
        select: { message: true, inspection: { select: { items: { select: { itemKey: true } } } } },
      }) : Promise.resolve([]),
    ]);

    const today = nairobiToday();
    const overdue = spareOverdueCount(overdueRows.map((row) => ({
      payMode: row.payMode,
      invoiceStatus: row.invoiceStatus,
      dueDate: row.dueDate,
      paidKes: row.paidKes,
      totalKes: issueTotal(row.lines),
    })), today);
    const creditWaiting = creditRows.length;
    const creditApprovable = creditRows.filter((row) => spareCreditWaitsOn(user, row)).length;
    const jobCards = openCards.filter((card) => spareJobCardWaitsOn(user, {
      status: card.status,
      findings: card.findings,
      workDone: card.workDone,
      noPartsNeeded: card.noPartsNeeded,
      partsDone: card.partsDone,
      signatures: card.signatures,
      jobType: card.jobType,
      lines: card.issues.flatMap((issue) => issue.lines.map((line) => ({ ...line, status: issue.status }))),
    })).length;
    const approvals = spareApprovalsBadge(user, {
      pendingIssues,
      pendingCounts,
      creditPending: creditApprovable,
      pendingPrices,
      pendingDeletes,
      pendingJobChanges,
      paperWaiting,
      noOldPartWaiting,
    });
    const tyreCount = tyreAlerts.filter((alert) => spareTyreAlertOpen(alert.message, alert.inspection.items.map((item) => item.itemKey))).length;

    return spareTabBadgeMap(user, {
      openOrders,
      handoverLines,
      jobCards,
      tyreAlerts: tyreCount,
      awaitingPayment,
      creditWaiting,
      overdue,
      approvals,
      needPrice,
      pendingPrices,
      pendingDeletes,
    });
  } catch {
    return {};
  }
}
