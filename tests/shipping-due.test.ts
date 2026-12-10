import { describe, expect, it } from "vitest";
import { shippingDuePdf } from "../src/lib/shipping-due-pdf";
import {
  amountChangeResetsApproval,
  containerCell,
  dueTotals,
  nextScdNumber,
  shippingClearedLines,
  shippingDueLines,
  type DueChargeInput,
} from "../src/lib/shipping-due";
import { canSeeShippingDue } from "../src/server/shipping-due";
import { makePrincipal } from "../src/lib/permissions";

const base = (over: Partial<DueChargeInput> = {}): DueChargeInput => ({
  id: "p1",
  blId: "bl1",
  consignee: "HIGHPOINT",
  client: "KAISH",
  blNumber: "BL1",
  goods: "Steel pipes",
  shippingLine: "MSC",
  containers: [{ size: "40FT", number: "MSCU1" }, { size: "40FT", number: "MSCU2" }],
  charge: "DO payment",
  approvedBy: "Wanjiku",
  approvedAt: "2026-12-10T08:00:00.000Z",
  currency: "USD",
  amount: 100,
  doPaid: false,
  ...over,
});

describe("shipping charges due", () => {
  it("lists approved unpaid charges and drops a single charge once DO Paid is ticked", () => {
    const open = shippingDueLines([base()], null, 135);
    expect(open).toHaveLength(1);
    expect(open[0].usd).toBe(100);
    expect(open[0].ksh).toBe(13500);
    expect(open[0].flag).toBe("");
    expect(shippingDueLines([base({ doPaid: true })], null, 135)).toHaveLength(1);
    expect(shippingDueLines([base({ doPaid: true, popAttached: true })], null, 135)).toEqual([]);
    const cleared = shippingClearedLines([base({ doPaid: true, popAttached: true, paidAt: "2026-12-10 20:20", paidBy: "Asha", popId: "file-1", popName: "pop.pdf" })], 135);
    expect(cleared).toHaveLength(1);
    expect(cleared[0].paidBy).toBe("Asha");
    expect(cleared[0].popId).toBe("file-1");
  });

  it("flags a BL that appears twice and a charge approved after DO Paid", () => {
    const lines = shippingDueLines(
      [base(), base({ id: "p2", amount: 40, currency: "KSH" }), base({ id: "p3", blId: "bl2", blNumber: "BL2", doPaid: true }), base({ id: "p4", blId: "bl2", blNumber: "BL2", doPaid: true })],
      null,
      135,
    );
    expect(lines.map((line) => line.id)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(lines[0].flag).toMatch(/more than once/);
    expect(lines[2].flag).toMatch(/DO Paid/);
    expect(lines[1].usd).toBeCloseTo(40 / 135, 2);
    expect(containerCell(base().containers)).toBe("2 x 40FT: MSCU1, MSCU2");
    const totals = dueTotals(lines);
    expect(totals.usd).toBeGreaterThan(0);
    expect(totals.ksh).toBeGreaterThan(0);
  });

  it("filters by approval date and numbers printouts", () => {
    expect(shippingDueLines([base()], "2026-12-09", 135)).toEqual([]);
    expect(shippingDueLines([base()], "2026-12-10", 135)).toHaveLength(1);
    expect(nextScdNumber(2026, [])).toBe("SCD-2026-0001");
    expect(nextScdNumber(2026, ["SCD-2026-0001", "SCD-2025-0009"])).toBe("SCD-2026-0002");
  });

  it("sends an edited approved amount back for approval", () => {
    expect(amountChangeResetsApproval("APPROVED", 100, "USD", 120, "USD")).toBe(true);
    expect(amountChangeResetsApproval("APPROVED", 100, "USD", 100, "USD")).toBe(false);
    expect(amountChangeResetsApproval("PENDING", 100, "USD", 120, "USD")).toBe(false);
  });

  it("lets Accounts, Admin and Super Admin see the report", () => {
    expect(canSeeShippingDue(makePrincipal(["ACCOUNTANT"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canSeeShippingDue(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canSeeShippingDue(makePrincipal(["DELIVERY"]))).toBe(false);
  });

  it("prints a plain PDF without letterhead", async () => {
    const lines = shippingDueLines([base()], null, 135);
    const pdf = await shippingDuePdf({
      number: "SCD-2026-0001",
      printedAt: "10 Dec 2026, 12:00",
      printedBy: "Wanjiku",
      fxRate: 135,
      fxRateOn: "2026-12-10",
      lines,
      totalUsd: 100,
      totalKsh: 13500,
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).not.toMatch(/Power Beyond Cargo|letterhead/i);
  });
});
