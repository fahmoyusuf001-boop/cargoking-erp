import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  afterRedo,
  allContainersReturned,
  canModifyLockedMonth,
  chargeLabel,
  clientIssues,
  containerReturned,
  dashboardAlerts,
  depositPending,
  doCurrentStatus,
  doIssuedBlockers,
  doLodgedIssues,
  doStatusIssues,
  matchTelexFollowUp,
  telexAnswerOf,
  telexDaysPending,
  telexFollowUpText,
  telexReminderOpen,
  emptyClock,
  expiryState,
  inFirstWeek,
  isDoPayment,
  monthLocked,
  payBlockers,
  previousMonthKey,
  reachesEmptyReturn,
  reachesStatement,
  showsOnDelivery,
  rejectIssues,
  shippingUrgent,
  signupIssues,
  sortByUrgency,
  statementIssues,
} from "../src/lib/office";
import { can, makePrincipal } from "../src/lib/permissions";

const draft = {
  cargoType: "CONTAINERIZED" as const,
  portCfs: 0,
  shippingAmount: 100,
  shippingCurrency: "KSH" as const,
  kraFacilitation: 0,
  operations: 0,
  transportation: 0,
  destination: "NAIROBI",
  extraTransport: 0,
  other: [],
};

describe("client and signup", () => {
  it("requires a client, and a specify line for OTHER", () => {
    expect(clientIssues("", "")).toEqual(["CLIENT is required"]);
    expect(clientIssues("KAISH", "")).toEqual([]);
    expect(clientIssues("OTHER", "")[0]).toMatch(/Specify/);
    expect(clientIssues("OTHER", "DEMO Depot Co")).toEqual([]);
  });

  it("keeps a new account inactive until an admin approves the chosen role", () => {
    expect(signupIssues("DELIVERY", "")).toEqual([]);
    expect(signupIssues("OTHER", "")[0]).toMatch(/Specify/);
    expect(signupIssues("OWNER", "")[0]).toMatch(/Choose a role/);
    const waiting = makePrincipal(["DELIVERY"]);
    expect(can(waiting, "DELIVERY", "edit")).toBe(true);
    expect(can(waiting, "ACCOUNTS", "view")).toBe(false);
    expect(can(waiting, "CLEARING", "view")).toBe(false);
  });
});

describe("delivery payments", () => {
  it("blocks Pay until the invoice is attached", () => {
    expect(payBlockers(1000, false)).toContain("Invoice required");
    expect(payBlockers(0, true)[0]).toMatch(/amount/);
    expect(payBlockers(1000, true)).toEqual([]);
  });

  it("sends a rejection back to pending on re-do and keeps the reason required", () => {
    expect(rejectIssues(" ")).toEqual(["A reason is required"]);
    expect(rejectIssues("Invoice does not match the amount")).toEqual([]);
    expect(afterRedo("REJECTED")).toBe("DRAFT");
    expect(afterRedo("APPROVED")).toBeNull();
  });

  it("labels extra charges by type, not as a DO payment", () => {
    expect(isDoPayment("DO")).toBe(true);
    expect(chargeLabel("DO", "SHIPPING")).toBe("DO payment");
    expect(chargeLabel("EXTRA", "DETENTION")).toBe("Detention");
    expect(chargeLabel("EXTRA", "OTHER", "Scanner")).toBe("Other: Scanner");
    expect(isDoPayment("EXTRA")).toBe(false);
  });

  it("flags shipping as urgent once gate in is 2 or more days old", () => {
    expect(shippingUrgent("2026-12-08", "2026-12-10", false)).toBe(true);
    expect(shippingUrgent("2026-12-09", "2026-12-10", false)).toBe(false);
    expect(shippingUrgent("2026-12-01", "2026-12-10", true)).toBe(false);
    const sorted = sortByUrgency([
      { blNumber: "FRESH", urgent: false, gateInDate: "2026-12-10" },
      { blNumber: "OLD", urgent: true, gateInDate: "2026-12-01" },
      { blNumber: "OLDER", urgent: true, gateInDate: "2026-11-20" },
    ]);
    expect(sorted.map((row) => row.blNumber)).toEqual(["OLDER", "OLD", "FRESH"]);
  });

  it("shows a discharged or gated-in file on Delivery Order before entry is registered", () => {
    expect(showsOnDelivery({ gateInDate: "2026-12-01" })).toBe(true);
    expect(showsOnDelivery({ dischargeDate: "2026-12-01" })).toBe(true);
    expect(showsOnDelivery({ containerGateIn: "2026-12-01" })).toBe(true);
    expect(showsOnDelivery({})).toBe(false);
  });

  it("hides expiry dates until DO Issued, then requires both dates", () => {
    expect(doStatusIssues({ issued: false, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "yes", telexConfirmedBy: "Halima" })).toEqual([]);
    expect(doStatusIssues({ issued: true, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "yes", telexConfirmedBy: "Halima" }).length).toBe(3);
    expect(doStatusIssues({ doExpiry: "2026-12-20", guaranteeExpiry: "2026-12-28", hasGuarantee: true, telex: "yes", telexConfirmedBy: "" })[0]).toMatch(/Confirmed by/);
    expect(doStatusIssues({ issued: true, doExpiry: "2026-12-20", guaranteeExpiry: "2026-12-28", hasGuarantee: true, telex: "no", telexAskedWho: "Line desk", telexFollowUpId: "user-1" }).join(" ")).toMatch(/while telex is No/);
    expect(doStatusIssues({ issued: false, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "" })[0]).toMatch(/Yes or No/);
    expect(doStatusIssues({ issued: false, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "no" }).join(" ")).toMatch(/Asked who/);
    expect(doStatusIssues({ issued: false, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "no", telexAskedWho: "Agent" }).join(" ")).toMatch(/following up/);
    expect(doStatusIssues({ issued: false, doExpiry: "", guaranteeExpiry: "", hasGuarantee: false, telex: "no", telexAskedWho: "Agent", telexFollowUp: "Night desk" })).toEqual([]);
    expect(telexFollowUpText({ stored: "user-1", userName: "Halima" })).toBe("Halima");
    expect(telexFollowUpText({ name: "Night desk", stored: "user-1", userName: "Halima" })).toBe("Night desk");
    expect(matchTelexFollowUp("Night desk", [{ id: "user-1", name: "Halima" }])).toEqual({ name: "Night desk", userId: null });
    expect(matchTelexFollowUp("user-1", [{ id: "user-1", name: "Halima" }])).toEqual({ name: "Halima", userId: "user-1" });
    expect(matchTelexFollowUp("Halima", [{ id: "user-1", name: "Halima" }])).toEqual({ name: "Halima", userId: "user-1" });
    const form = readFileSync("src/components/do-status-form.tsx", "utf8");
    expect(form).toContain('Asked who?<input type="text" name="telexAskedWho"');
    expect(form).toContain('Who is following up?<input type="text" name="telexFollowUp"');
    expect(form).not.toContain("<select name=\"telexFollowUpId\"");
    const save = readFileSync("src/server/flow-store.ts", "utf8");
    expect(save).toContain("telexFollowUpName: no ? followUp.name : null");
    expect(save).toContain("matchTelexFollowUp(typedFollowUp, followUsers)");
    expect(doStatusIssues({ paid: true, hasPop: false, paidAt: "", hasGuarantee: false, telex: "yes", telexConfirmedBy: "Halima" }).join(" ")).toMatch(/Proof of payment/);
    expect(doStatusIssues({ paid: true, hasPop: true, paidAt: "2026-12-10T20:20", hasGuarantee: false, telex: "yes", telexConfirmedBy: "Halima" })).toEqual([]);
    expect(telexAnswerOf(true)).toBe("yes");
    expect(telexAnswerOf(false)).toBe("no");
    expect(telexAnswerOf(null)).toBe("");
    expect(telexDaysPending(new Date("2026-12-12T12:00:00.000Z"), "2026-12-14")).toBe(2);
    expect(telexReminderOpen(new Date("2026-12-14T05:59:00.000Z"))).toBe(false);
    expect(telexReminderOpen(new Date("2026-12-14T06:00:00.000Z"))).toBe(true);
  });

  it("shows the latest D.O lodging and telex state", () => {
    expect(doCurrentStatus({ lodged: true, telexConfirmed: true })).toBe("D.O Lodged");
    expect(doCurrentStatus({ lodged: true, telexConfirmed: false })).toBe("D.O Lodged, No Telex");
    expect(doCurrentStatus({ lodged: true, telexConfirmed: null })).toBe("D.O Lodged, No Telex");
    expect(doCurrentStatus({ lodged: false, telexConfirmed: true })).toBe("NOT LODGED");
    expect(doCurrentStatus({ lodged: false, telexConfirmed: false })).toBe("NOT LODGED, No Telex");
    expect(doCurrentStatus({ lodged: false, telexConfirmed: null })).toBe("NOT LODGED, No Telex");
    expect(depositPending({ depositNeeded: true, hasDepositProof: false })).toBe(true);
    expect(depositPending({ depositNeeded: true, hasDepositProof: true })).toBe(false);
    expect(depositPending({ depositNeeded: false, hasDepositProof: false })).toBe(false);
    const page = readFileSync("src/app/(app)/delivery/page.tsx", "utf8");
    expect(page).toContain('<th>BL</th>{tab === "status" ? <th>D.O Current Status</th> : null}<th>Entry Registered</th>');
    expect(page).toContain("do-status-missing");
    expect(page).toContain("Deposit Pending");
  });

  it("blocks DO Lodged and DO Issued until telex is Yes and the deposit proof is attached", () => {
    expect(doLodgedIssues({ lodged: true, telex: "no" })).toEqual(["DO Lodged stays off until telex is Yes."]);
    expect(doLodgedIssues({ lodged: true, previouslyLodged: true, telex: "no" })).toEqual([]);
    expect(doLodgedIssues({ lodged: true, telex: "yes" })).toEqual([]);
    expect(doIssuedBlockers({ telex: "no", depositNeeded: false, hasDepositProof: false })).toEqual(["DO Issued cannot be saved while telex is No"]);
    expect(doIssuedBlockers({ telex: "", depositNeeded: false, hasDepositProof: true })).toEqual(["DO Issued stays off until telex is Yes."]);
    expect(doIssuedBlockers({ telex: "yes", depositNeeded: true, hasDepositProof: false })).toEqual(["DO Issued stays off until the container deposit attachment is uploaded."]);
    expect(doIssuedBlockers({ telex: "yes", depositNeeded: true, hasDepositProof: true })).toEqual([]);
    expect(doStatusIssues({ issued: true, lodged: true, doExpiry: "2026-12-20", guaranteeExpiry: "2026-12-28", hasGuarantee: true, telex: "yes", telexConfirmedBy: "Halima", depositNeeded: true, hasDepositProof: false }).join(" ")).toMatch(/deposit attachment/);
    expect(doStatusIssues({ lodged: true, hasGuarantee: false, telex: "no", telexAskedWho: "Line desk", telexFollowUpId: "user-1" }).join(" ")).toMatch(/DO Lodged stays off/);
    expect(doStatusIssues({ lodged: true, previouslyLodged: true, hasGuarantee: false, telex: "no", telexAskedWho: "Line desk", telexFollowUpId: "user-1" })).toEqual([]);
    const form = readFileSync("src/components/do-status-form.tsx", "utf8");
    const editable = form.slice(form.indexOf("<form"));
    const telexAt = editable.indexOf("Telex released");
    const depositAt = editable.indexOf("<DepositFields");
    const lodgedAt = editable.indexOf("> DO Lodged</label>");
    const issuedAt = editable.indexOf("> DO Issued</label>");
    const guaranteeAt = editable.indexOf("Guarantee number");
    expect(telexAt).toBeGreaterThan(-1);
    expect(depositAt).toBeGreaterThan(telexAt);
    expect(lodgedAt).toBeGreaterThan(depositAt);
    expect(issuedAt).toBeGreaterThan(lodgedAt);
    expect(guaranteeAt).toBeGreaterThan(issuedAt);
    expect(form).toContain("DO Lodged stays off until telex is Yes.");
    const server = readFileSync("src/server/flow-store.ts", "utf8");
    expect(server).toContain('slotKey === "depositproof"');
    expect(server).toContain("previouslyLodged: Boolean(bl.doRecord?.lodged)");
  });
});

describe("statements and months", () => {
  it("requires the CFS amount and the CFS invoice before save", () => {
    expect(statementIssues(draft, {})).toContain("PORT/CFS CHARGES are required");
    expect(statementIssues({ ...draft, portCfs: 15000 }, {})).toContain("Invoice required");
    expect(statementIssues({ ...draft, portCfs: 15000 }, { portCfs: true })).toEqual([]);
    expect(statementIssues({ ...draft, portCfs: 15000, destination: "NAKURU", extraTransport: 0 }, { portCfs: true })[0]).toMatch(/EXTRA TRANSPORT/);
  });

  it("locks a month when it is closed or every statement is complete, and only an admin can edit", () => {
    expect(monthLocked({ closed: false, total: 2, complete: 1 })).toBe(false);
    expect(monthLocked({ closed: false, total: 2, complete: 2 })).toBe(true);
    expect(monthLocked({ closed: true, total: 2, complete: 0 })).toBe(true);
    expect(canModifyLockedMonth(false, true)).toBe(false);
    expect(canModifyLockedMonth(true, true)).toBe(true);
    expect(inFirstWeek("2026-12-07")).toBe(true);
    expect(inFirstWeek("2026-12-10")).toBe(false);
    expect(previousMonthKey("2026-12-10")).toBe("2026-11");
  });
});

describe("empty returns", () => {
  it("skips loose cargo and waits for an approved DO payment", () => {
    expect(reachesEmptyReturn("LOOSE", true)).toBe(false);
    expect(reachesEmptyReturn("CONTAINERIZED", false)).toBe(false);
    expect(reachesEmptyReturn("CONTAINERIZED", true)).toBe(true);
    expect(reachesStatement(true)).toBe(true);
    expect(reachesStatement(false)).toBe(false);
  });

  it("counts a 7-day clock and confirms the BL only when every container is back", () => {
    expect(emptyClock("2026-12-10", "2026-12-10")).toMatchObject({ daysLeft: 7, detentionDays: 0 });
    expect(emptyClock("2026-12-04", "2026-12-10")).toMatchObject({ daysLeft: 1, due: true, overdue: false });
    expect(emptyClock("2026-12-01", "2026-12-10")).toMatchObject({ daysLeft: 0, detentionDays: 2, overdue: true });
    expect(containerReturned({ dateReturned: "2026-12-10", confirmedBy: "Grace", hasEir: true, depot: "DEMO Depot" })).toBe(true);
    expect(containerReturned({ dateReturned: "2026-12-10", confirmedBy: "Grace", hasEir: false, depot: "DEMO Depot" })).toBe(false);
    expect(allContainersReturned([true, false])).toBe(false);
    expect(allContainersReturned([true, true])).toBe(true);
    expect(allContainersReturned([])).toBe(false);
    expect(expiryState("2026-12-12", "2026-12-10")).toBe("soon");
    expect(expiryState("2026-12-09", "2026-12-10")).toBe("overdue");
  });
});

describe("dashboards stay inside the role", () => {
  const facts = {
    today: "2026-12-10",
    urgentPayments: [{ id: "1", blNumber: "DEMOBL-URGENT" }],
    rejected: [{ id: "2", blNumber: "DEMOBL-REJECT" }],
    pendingApprovals: [{ id: "3", blNumber: "DEMOBL-REVIEW", label: "DO payment" }],
    missingCfs: [{ id: "4", blNumber: "DEMOBL-OPEN" }],
    emptyAlerts: [{ id: "5", blNumber: "DEMOBL-LATE", detail: "2 detention day(s)" }],
    expiryAlerts: [{ id: "6", blNumber: "DEMOBL-OPEN", detail: "Guarantee expiry overdue" }],
    incompletePrevious: [{ id: "7", blNumber: "DEMOBL-OLD" }],
    etasDue: [{ id: "8", blNumber: "DEMOBL-WAIT" }],
  };

  it("shows each team only its own tasks, and the admin sees the major alerts", () => {
    const delivery = dashboardAlerts(["DELIVERY"], facts).map((item) => item.title).join(" ");
    expect(delivery).toMatch(/Urgent/);
    expect(delivery).toMatch(/Rejected/);
    expect(delivery).not.toMatch(/CFS/);
    const accounts = dashboardAlerts(["ACCOUNTANT"], facts).map((item) => item.title).join(" ");
    expect(accounts).toMatch(/Pending approval/);
    expect(accounts).toMatch(/CFS/);
    expect(accounts).not.toMatch(/DEMOBL-OLD/);
    const week = dashboardAlerts(["ACCOUNTANT"], { ...facts, today: "2026-12-03" }).map((item) => item.title).join(" ");
    expect(week).toMatch(/DEMOBL-OLD/);
    expect(dashboardAlerts(["EMPTY"], facts).map((item) => item.title).join(" ")).toMatch(/DEMOBL-LATE/);
    expect(dashboardAlerts(["UPDATES"], facts).map((item) => item.title).join(" ")).toMatch(/DEMOBL-WAIT/);
    const admin = dashboardAlerts(["OWNER"], facts).map((item) => item.detail).join(" ");
    expect(admin).toMatch(/Guarantee expiry/);
    expect(admin).toMatch(/DEMOBL-OLD|last gate-in month|Previous month/i);
  });
});
