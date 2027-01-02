import { describe, expect, it } from "vitest";
import {
  depositBanner,
  depositLeavesDoStage,
  depositNeededPatch,
  depositRecordPatch,
  depositStatusIssues,
  heldByCurrency,
  lineSummary,
  refundIssues,
  shortAmount,
} from "../src/lib/deposits";
import { canRefundDeposits, canSeeDeposits, makePrincipal } from "../src/lib/permissions";

const yes = {
  answer: "yes" as const,
  shippingLine: "MAERSK",
  amount: 500,
  currency: "USD",
  approvedBy: "Amina",
  paidOn: "2026-12-15",
  hasProof: true,
};

describe("container deposits", () => {
  it("requires Yes or No and does not assume an answer", () => {
    expect(depositStatusIssues({ answer: "" })).toEqual(["Choose Yes or No for container deposit needed"]);
    expect(depositStatusIssues({ answer: "no" })).toEqual([]);
  });

  it("requires the Yes fields and a proof", () => {
    expect(depositStatusIssues({ ...yes, shippingLine: " ", amount: 0, currency: "GBP", approvedBy: "", paidOn: "", hasProof: false })).toEqual([
      "Shipping line name is required",
      "Deposit amount must be greater than 0",
      "Choose a currency",
      "Approved by is required",
      "Date paid is required",
      "Proof of deposit paid is required",
    ]);
    expect(depositStatusIssues(yes)).toEqual([]);
  });

  it("writes the deposit beside the delivery order and does not touch the stage", () => {
    const needed = depositNeededPatch("yes");
    const record = depositRecordPatch({ shippingLine: "MAERSK", amount: 500, currency: "usd", approvedBy: "Amina", paidOn: "2026-12-15" });
    expect(needed).toEqual({ containerDepositNeeded: true });
    expect(depositLeavesDoStage(needed)).toBe(true);
    expect(depositLeavesDoStage(record)).toBe(true);
    expect(record.currency).toBe("USD");
  });

  it("requires a reason when the refund is short and a note when it is more", () => {
    expect(shortAmount(500, 400)).toBe(100);
    expect(refundIssues({ paid: 500, received: 400, collectedBy: "Yusuf", refundDate: "2026-12-15", hasProof: true, shortReason: "" })).toContain("Reason for short refund is required");
    expect(refundIssues({ paid: 500, received: 400, collectedBy: "Yusuf", refundDate: "2026-12-15", hasProof: true, shortReason: "Bank charge" })).toEqual([]);
    expect(refundIssues({ paid: 500, received: 500, collectedBy: "Yusuf", refundDate: "2026-12-15", hasProof: true })).toEqual([]);
    expect(refundIssues({ paid: 500, received: 600, collectedBy: "Yusuf", refundDate: "2026-12-15", hasProof: true, overNote: "" })).toContain("Amount received is more than the deposit. A note is required");
    expect(refundIssues({ paid: 500, received: 600, collectedBy: "Yusuf", refundDate: "2026-12-15", hasProof: true, overNote: "Interest" })).toEqual([]);
  });

  it("keeps each currency separate and sorts shipping lines by the amount held", () => {
    expect(heldByCurrency([{ currency: "USD", amount: 10 }, { currency: "KES", amount: 5 }, { currency: "USD", amount: 2.5 }])).toEqual([
      { currency: "KES", total: 5 },
      { currency: "USD", total: 12.5 },
    ]);
    const lines = lineSummary([
      { shippingLine: "MAERSK", currency: "USD", amount: 100, days: 4 },
      { shippingLine: "EVERGREEN", currency: "KES", amount: 9000, days: 12 },
      { shippingLine: "MAERSK", currency: "USD", amount: 50, days: 2 },
    ]);
    expect(lines.map((line) => line.line)).toEqual(["EVERGREEN", "MAERSK"]);
    expect(lines[1].count).toBe(2);
    expect(lines[1].oldest).toBe(4);
    expect(lines[0].totals).toEqual([{ currency: "KES", total: 9000 }]);
  });

  it("lets Delivery Order and Accounts view deposits, and only the granted role mark a refund", () => {
    const delivery = makePrincipal(["DELIVERY"]);
    const accounts = makePrincipal(["ACCOUNTANT"]);
    const granted = makePrincipal(["DELIVERY"], { grants: ["deposit_refunds"] });
    const updates = makePrincipal(["UPDATES"]);
    expect(canSeeDeposits(delivery)).toBe(true);
    expect(canSeeDeposits(accounts)).toBe(true);
    expect(canSeeDeposits(updates)).toBe(false);
    expect(canRefundDeposits(delivery)).toBe(false);
    expect(canRefundDeposits(accounts)).toBe(false);
    expect(canRefundDeposits(granted)).toBe(true);
    expect(canRefundDeposits(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canRefundDeposits(makePrincipal(["OWNER"]))).toBe(true);
  });

  it("names the deposit search banner from the real dates", () => {
    expect(depositBanner("pending", "2026-12-15", null)).toBe("Pending deposit since 15/12/2026");
    expect(depositBanner("refunded", "2026-12-01", "2026-12-15")).toBe("Refunded 15/12/2026");
    expect(depositBanner("pending", null, null)).toBe("Pending deposit");
  });
});
