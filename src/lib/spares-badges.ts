import { isSuperAdmin } from "@/lib/account-guards";
import {
  canApproveSparePrice,
  canApproveSpares,
  canHandOverSpareJobPart,
  canProposeSparePrice,
  canReceiveSpares,
  canSeeSpares,
  canUseSparesAccounts,
  canUseTyresTab,
  canCloseSpareJobCard,
  canWorkSpareJobCard,
  isAdmin,
  isJobCardClerk,
  isSparesClerk,
  isSparesManager,
  type Principal,
} from "@/lib/permissions";
import { spareInvoiceOverdue } from "@/lib/spares";
import { spareJobCurrentStep, spareSignatureDone, type SpareJobStepInput } from "@/lib/spares-jobs";

export type SpareTabBadges = Record<string, number>;

export type SpareJobBadgeCard = SpareJobStepInput & { jobType?: string };

export type SpareCreditBadgeRow = {
  outsideTruck: boolean;
};

export type SpareOverdueBadgeRow = {
  payMode: string;
  invoiceStatus: string;
  dueDate: Date | string | null;
  paidKes: number;
  totalKes: number;
};

export type SpareApprovalQueues = {
  pendingIssues: number;
  pendingCounts: number;
  creditPending: number;
  pendingPrices: number;
  pendingDeletes: number;
  pendingJobChanges: number;
  paperWaiting: number;
  noOldPartWaiting: number;
};

export function spareBadgeNumber(value: number | null | undefined): number {
  const count = Math.round(Number(value) || 0);
  return count > 0 ? count : 0;
}

function signed(card: SpareJobBadgeCard, role: string): boolean {
  return spareSignatureDone(card.signatures.find((row) => row.role === role));
}

/** A job card counts when the next action belongs to this user. */
export function spareJobCardWaitsOn(user: Principal | null | undefined, card: SpareJobBadgeCard): boolean {
  if (!user || card.status !== "OPEN") return false;
  const step = spareJobCurrentStep(card);
  const supervisorName = card.signatures.find((row) => row.role === "SUPERVISOR")?.signerName;
  if ((step === 4 || card.jobType === "SERVICE") && canCloseSpareJobCard(user, supervisorName)) return true;
  const frontDone = signed(card, "DRIVER_HANDOVER") && signed(card, "MECHANIC") && signed(card, "SUPERVISOR");
  const aliDone = signed(card, "SPARES_MANAGER");
  const paperWaiting = card.signatures.some((row) => row.paper && !row.paperConfirmed);
  if (canApproveSpares(user)) {
    if (paperWaiting) return true;
    if (frontDone && !aliDone) return true;
    if (frontDone && card.lines.some((line) => line.status === "PENDING")) return true;
    return false;
  }
  if (!canWorkSpareJobCard(user)) return false;
  if (step === 2) return true;
  if (step === 3 && !frontDone) return true;
  return false;
}

/** Outside-truck credit waits for Admin. Other credit waits for the Spares manager or an admin. */
export function spareCreditWaitsOn(user: Principal | null | undefined, row: SpareCreditBadgeRow): boolean {
  if (!canApproveSpares(user)) return false;
  if (row.outsideTruck && !(isAdmin(user) || isSuperAdmin(user))) return false;
  return true;
}

export function spareCreditVisibleTo(user: Principal | null | undefined): boolean {
  return canApproveSpares(user);
}

export function spareOverdueCount(rows: SpareOverdueBadgeRow[], today: string): number {
  return rows.filter((row) => spareInvoiceOverdue(row, today)).length;
}

/** Every pending approval this user can decide. One approve or reject drops the total by one. */
export function spareApprovalsBadge(user: Principal | null | undefined, queues: SpareApprovalQueues): number {
  if (!user) return 0;
  let total = 0;
  if (canApproveSpares(user)) {
    total += spareBadgeNumber(queues.pendingIssues);
    total += spareBadgeNumber(queues.pendingCounts);
    total += spareBadgeNumber(queues.creditPending);
    total += spareBadgeNumber(queues.paperWaiting);
    total += spareBadgeNumber(queues.noOldPartWaiting);
  }
  if (canApproveSparePrice(user)) total += spareBadgeNumber(queues.pendingPrices);
  if (isSuperAdmin(user)) {
    total += spareBadgeNumber(queues.pendingDeletes);
    total += spareBadgeNumber(queues.pendingJobChanges);
  }
  return total;
}

export function spareBadgeRole(user: Principal | null | undefined): "admin" | "super" | "manager" | "jobClerk" | "storeClerk" | "accounts" | "none" {
  if (!user || !canSeeSpares(user)) return "none";
  if (isSuperAdmin(user)) return "super";
  if (isAdmin(user)) return "admin";
  if (user.sparesManager === true || isSparesManager(user)) return "manager";
  if (isJobCardClerk(user) && !isSparesClerk(user)) return "jobClerk";
  if (isSparesClerk(user)) return "storeClerk";
  if (canUseSparesAccounts(user)) return "accounts";
  return "none";
}

export function spareTyreAlertOpen(message: string, itemKeys: string[]): boolean {
  if (itemKeys.includes("tyres-tab")) return true;
  const text = message.toLowerCase();
  if (text.includes("tyre") || text.includes("missing")) return true;
  return text.includes(" expected ") && text.includes(" found ");
}

export function spareVisibleBadge(badges: SpareTabBadges, href: string): number {
  return spareBadgeNumber(badges[href]);
}

export function spareTabBadgeMap(user: Principal, input: {
  openOrders: number;
  handoverLines: number;
  jobCards: number;
  tyreAlerts: number;
  awaitingPayment: number;
  creditWaiting: number;
  overdue: number;
  approvals: number;
  needPrice: number;
  pendingPrices: number;
  pendingDeletes: number;
}): SpareTabBadges {
  const badges: SpareTabBadges = {};
  const put = (href: string, count: number, show: boolean) => {
    const value = spareBadgeNumber(count);
    if (show && value > 0) badges[href] = value;
  };
  put("/spares/receive", input.openOrders, canReceiveSpares(user));
  put("/spares/issue", input.handoverLines, canHandOverSpareJobPart(user));
  put("/spares/jobs", input.jobCards, canWorkSpareJobCard(user));
  put("/tyres", input.tyreAlerts, canUseTyresTab(user) && (isSparesManager(user) || isAdmin(user) || isSuperAdmin(user)));
  put("/spares/sales", input.awaitingPayment + (canApproveSpares(user) || canUseSparesAccounts(user) ? input.overdue : 0), canReceiveSpares(user) || canApproveSpares(user) || canUseSparesAccounts(user));
  put("/spares/credit", input.creditWaiting + input.overdue, spareCreditVisibleTo(user));
  put("/spares/approvals", input.approvals, canApproveSpares(user));
  put("/spares/orders", input.openOrders, canApproveSpares(user));
  put("/spares/prices", canApproveSparePrice(user) ? input.pendingPrices : input.needPrice, canProposeSparePrice(user) || canApproveSparePrice(user));
  put("/spares/records", input.pendingDeletes, isSuperAdmin(user));
  put("/spares/accounts", input.overdue, canUseSparesAccounts(user));
  return badges;
}
