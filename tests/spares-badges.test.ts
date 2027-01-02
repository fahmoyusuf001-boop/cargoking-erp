import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { makePrincipal } from "../src/lib/permissions";
import {
  spareApprovalsBadge,
  spareBadgeRole,
  spareCreditWaitsOn,
  spareJobCardWaitsOn,
  spareTabBadgeMap,
  spareTyreAlertOpen,
  spareVisibleBadge,
} from "../src/lib/spares-badges";

const manager = makePrincipal(["OTHER"], { sparesManager: true, name: "Ali" });
const admin = makePrincipal(["OWNER"]);
const superAdmin = makePrincipal(["SUPER_ADMIN"]);
const jobClerk = makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true });
const storeClerk = makePrincipal(["SPARES_CLERK"]);
const accounts = makePrincipal(["ACCOUNTANT"]);

function card(partial: {
  status?: string;
  workDone?: string;
  partsDone?: boolean;
  noPartsNeeded?: boolean;
  signatures?: { role: string; paper?: boolean; paperConfirmed?: boolean }[];
  lines?: { status: string; oldPartReturned?: boolean; oldPartQty?: number }[];
}) {
  return {
    status: partial.status || "OPEN",
    findings: "",
    workDone: partial.workDone ?? "Brake check",
    noPartsNeeded: partial.noPartsNeeded ?? false,
    partsDone: partial.partsDone ?? true,
    signatures: partial.signatures || [],
    lines: partial.lines || [{ status: "APPROVED", oldPartReturned: true, oldPartQty: 1 }],
  };
}

const frontSigned = [
  { role: "DRIVER_HANDOVER" },
  { role: "MECHANIC" },
  { role: "SUPERVISOR" },
];

describe("spares tab badges", () => {
  it("counts job cards waiting on Ali, the job card clerk, and the store clerk", () => {
    const waitingAli = card({ signatures: frontSigned });
    const clerkStep = card({ partsDone: false, lines: [] });
    const finish = card({ signatures: [...frontSigned, { role: "SPARES_MANAGER" }] });
    expect(spareJobCardWaitsOn(manager, waitingAli)).toBe(true);
    expect(spareJobCardWaitsOn(manager, clerkStep)).toBe(false);
    expect(spareJobCardWaitsOn(manager, finish)).toBe(false);
    expect(spareJobCardWaitsOn(jobClerk, finish)).toBe(true);
    expect(spareJobCardWaitsOn(manager, { ...finish, jobType: "SERVICE" })).toBe(false);
    expect(spareJobCardWaitsOn(jobClerk, { ...clerkStep, jobType: "SERVICE" })).toBe(true);
    expect(spareJobCardWaitsOn(jobClerk, clerkStep)).toBe(true);
    expect(spareJobCardWaitsOn(jobClerk, waitingAli)).toBe(false);
    expect(spareJobCardWaitsOn(storeClerk, card({
      partsDone: true,
      lines: [{ status: "PENDING", oldPartReturned: false, oldPartQty: 0 }],
    }))).toBe(true);
    expect(spareJobCardWaitsOn(accounts, waitingAli)).toBe(false);
    expect(spareJobCardWaitsOn(manager, { ...waitingAli, status: "CLOSED" })).toBe(false);
  });

  it("drops the Ali job card count after he signs", () => {
    const waiting = card({ signatures: frontSigned, lines: [{ status: "PENDING", oldPartReturned: true, oldPartQty: 1 }] });
    const signed = card({ signatures: [...frontSigned, { role: "SPARES_MANAGER" }] });
    expect([waiting, card({ signatures: frontSigned })].filter((row) => spareJobCardWaitsOn(manager, row))).toHaveLength(2);
    expect([signed, card({ signatures: frontSigned })].filter((row) => spareJobCardWaitsOn(manager, row))).toHaveLength(1);
    expect(spareJobCardWaitsOn(manager, signed)).toBe(false);
    expect(spareJobCardWaitsOn(jobClerk, signed)).toBe(true);
  });

  it("counts every approval the user can decide and drops by one after a decision", () => {
    const queues = {
      pendingIssues: 3,
      pendingCounts: 1,
      creditPending: 1,
      pendingPrices: 1,
      pendingDeletes: 2,
      pendingJobChanges: 1,
      paperWaiting: 1,
      noOldPartWaiting: 1,
    };
    expect(spareApprovalsBadge(manager, queues)).toBe(8);
    expect(spareApprovalsBadge(manager, { ...queues, pendingIssues: 2 })).toBe(7);
    expect(spareApprovalsBadge(admin, queues)).toBe(8);
    expect(spareApprovalsBadge(admin, { ...queues, pendingPrices: 0 })).toBe(7);
    expect(spareApprovalsBadge(superAdmin, queues)).toBe(11);
    expect(spareApprovalsBadge(superAdmin, { ...queues, pendingDeletes: 1 })).toBe(10);
    expect(spareApprovalsBadge(storeClerk, queues)).toBe(0);
    expect(spareApprovalsBadge(jobClerk, queues)).toBe(0);
    expect(spareCreditWaitsOn(manager, { outsideTruck: true })).toBe(false);
    expect(spareCreditWaitsOn(admin, { outsideTruck: true })).toBe(true);
    expect(spareCreditWaitsOn(manager, { outsideTruck: false })).toBe(true);
  });

  it("maps badges per role and hides a zero count", () => {
    const input = {
      openOrders: 4,
      handoverLines: 2,
      jobCards: 1,
      tyreAlerts: 2,
      awaitingPayment: 1,
      creditWaiting: 2,
      overdue: 1,
      approvals: 5,
      needPrice: 1,
      pendingPrices: 1,
      pendingDeletes: 3,
    };
    const ali = spareTabBadgeMap(manager, input);
    expect(ali["/spares/receive"]).toBe(4);
    expect(ali["/spares/orders"]).toBe(4);
    expect(ali["/spares/issue"]).toBe(2);
    expect(ali["/spares/jobs"]).toBe(1);
    expect(ali["/spares/approvals"]).toBe(5);
    expect(ali["/spares/credit"]).toBe(3);
    expect(ali["/tyres"]).toBe(2);
    expect(ali["/spares/prices"]).toBe(1);
    expect(ali["/spares/records"]).toBeUndefined();
    expect(spareTabBadgeMap(manager, { ...input, openOrders: 3 })["/spares/receive"]).toBe(3);
    expect(spareTabBadgeMap(storeClerk, input)["/spares/receive"]).toBe(4);
    expect(spareTabBadgeMap(storeClerk, input)["/spares/issue"]).toBe(2);
    expect(spareTabBadgeMap(storeClerk, input)["/spares/approvals"]).toBeUndefined();
    expect(spareTabBadgeMap(storeClerk, input)["/spares/prices"]).toBe(1);
    expect(spareTabBadgeMap(jobClerk, input)["/spares/prices"]).toBe(1);
    expect(spareTabBadgeMap(storeClerk, input)["/tyres"]).toBeUndefined();
    expect(spareTabBadgeMap(jobClerk, input)["/spares/jobs"]).toBe(1);
    expect(spareTabBadgeMap(jobClerk, input)["/spares/receive"]).toBeUndefined();
    expect(spareTabBadgeMap(admin, input)["/spares/prices"]).toBe(1);
    expect(spareTabBadgeMap(superAdmin, input)["/spares/records"]).toBe(3);
    expect(spareTabBadgeMap(accounts, input)["/spares/accounts"]).toBe(1);
    expect(spareTabBadgeMap(accounts, input)["/spares/approvals"]).toBeUndefined();
    expect(spareVisibleBadge({}, "/spares/approvals")).toBe(0);
    expect(spareTabBadgeMap(manager, { ...input, approvals: 0 })["/spares/approvals"]).toBeUndefined();
    expect(spareBadgeRole(manager)).toBe("manager");
    expect(spareBadgeRole(jobClerk)).toBe("jobClerk");
    expect(spareBadgeRole(storeClerk)).toBe("storeClerk");
    expect(spareTyreAlertOpen("KDA200B: tyre AB12 missing from spare", [])).toBe(true);
    expect(spareTyreAlertOpen("KDA200B: drive 1 expected NEW 123, found 999", ["tyres-tab"])).toBe(true);
    expect(spareTyreAlertOpen("Windscreen cracked", ["glass"])).toBe(false);
  });

  it("renders the badge on the shared spares tab row and fails closed", () => {
    const nav = readFileSync("src/components/spares-nav.tsx", "utf8");
    expect(nav).toContain("spareTabBadges");
    expect(nav).toContain("spares-tab-badge");
    expect(nav).toContain('href: "/spares/approvals"');
    const server = readFileSync("src/server/spares-badges.ts", "utf8");
    expect(server).toContain("Promise.all");
    expect(server).toContain("return {}");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain(".spares-tab-badge");
    expect(readFileSync("prisma/migrations/20270102050000_spares_tab_badges/migration.sql", "utf8")).toContain("SparePurchaseOrder_status_deletedAt_idx");
  });
});
