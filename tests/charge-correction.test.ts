import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyChargeFields,
  correctionIssue,
  proposalFromFields,
  statementExtraTotal,
  type ChargeSnapshot,
} from "../src/lib/charge-correction";
import { showsInProcessedPayments, showsOnApprovedPayments, statementExtra, unpaidApprovedExtra } from "../src/lib/office";

const detention: ChargeSnapshot = {
  kind: "EXTRA",
  status: "APPROVED",
  chargeType: "DETENTION",
  description: null,
  amount: 12597,
  approvedAmount: 12597,
  paidAmount: null,
  currency: "USD",
  paidAt: null,
};

describe("extra charges on the payment lists", () => {
  it("keeps an approved unpaid extra on Approved Payments after the delivery order is issued", () => {
    expect(unpaidApprovedExtra({ kind: "EXTRA", status: "APPROVED", paidAmount: null })).toBe(true);
    expect(unpaidApprovedExtra({ kind: "EXTRA", status: "APPROVED", paidAmount: 12597 })).toBe(false);
    expect(unpaidApprovedExtra({ kind: "EXTRA", status: "VOID", paidAmount: null })).toBe(false);
    expect(showsOnApprovedPayments({ awaitingPay: false, issued: true, unpaidExtras: 1 })).toBe(true);
    expect(showsOnApprovedPayments({ awaitingPay: false, issued: true, unpaidExtras: 0 })).toBe(false);
    expect(showsOnApprovedPayments({ awaitingPay: true, issued: false, unpaidExtras: 0 })).toBe(true);
  });

  it("moves a paid extra with proof of payment to Processed Payments and drops a voided one", () => {
    expect(showsInProcessedPayments({ status: "APPROVED", kind: "EXTRA", paidAmount: 12597, popAttached: true, shippingPaid: true })).toBe(true);
    expect(showsInProcessedPayments({ status: "APPROVED", kind: "EXTRA", paidAmount: null, popAttached: false, shippingPaid: true })).toBe(false);
    expect(showsInProcessedPayments({ status: "VOID", kind: "EXTRA", paidAmount: 12597, popAttached: true, shippingPaid: true })).toBe(false);
    expect(showsInProcessedPayments({ status: "APPROVED", kind: "DO", paidAmount: 100, popAttached: true, shippingPaid: true })).toBe(true);
  });
});

describe("statement totals", () => {
  it("counts an approved extra once, paid or not, and drops a voided duplicate", () => {
    const open = { kind: "EXTRA", status: "APPROVED", amount: 12597 };
    const paid = { kind: "EXTRA", status: "APPROVED", amount: 12597 };
    const voided = { kind: "EXTRA", status: "VOID", amount: 12597 };
    expect(statementExtra(open)).toBe(true);
    expect(statementExtra(paid)).toBe(true);
    expect(statementExtra(voided)).toBe(false);
    expect(statementExtraTotal([open, paid])).toBe(25194);
    expect(statementExtraTotal([paid])).toBe(12597);
    expect(statementExtraTotal([open, voided])).toBe(12597);
    const markedPaid = applyChargeFields(detention, "EDIT", { paidAmount: 12597 });
    expect(statementExtra(markedPaid)).toBe(true);
    expect(statementExtraTotal([markedPaid])).toBe(12597);
    expect(statementExtra(applyChargeFields(detention, "VOID", {}))).toBe(false);
  });
});

describe("correction requests", () => {
  it("asks for a reason and a real change, and does not treat a blank edit as a change", () => {
    expect(correctionIssue(detention, "VOID", "short", {})).toMatch(/8 characters/);
    expect(correctionIssue(detention, "VOID", "Duplicate detention on this BL", {})).toBeNull();
    expect(correctionIssue(detention, "EDIT", "Wrong amount entered", {})).toMatch(/at least one field/);
    expect(correctionIssue(detention, "EDIT", "Wrong amount entered", proposalFromFields({ amount: "12000" }))).toBeNull();
    const edited = applyChargeFields(detention, "EDIT", { amount: 12000, currency: "KSH" });
    expect(edited.amount).toBe(12000);
    expect(edited.approvedAmount).toBe(12000);
    expect(edited.currency).toBe("KSH");
    expect(edited.status).toBe("APPROVED");
    expect(correctionIssue({ ...detention, status: "DRAFT" }, "VOID", "Duplicate detention on this BL", {})).toMatch(/approved or paid/);
  });
});

const { tx, prismaMock } = vi.hoisted(() => {
  const tx = {
    chargeCorrection: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    paymentRequest: { update: vi.fn() },
    paymentEvent: { create: vi.fn() },
    doRecord: { updateMany: vi.fn() },
  };
  const prismaMock = {
    paymentRequest: { findUnique: vi.fn() },
    chargeCorrection: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    paymentEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  };
  return { tx, prismaMock };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { writeAudit } from "@/lib/audit";
import { makePrincipal } from "../src/lib/permissions";
import { decideChargeCorrection, requestOrApplyCorrection } from "../src/server/charge-correction";

const payment = {
  id: "pay-extra",
  blId: "bl1",
  kind: "EXTRA",
  chargeType: "DETENTION",
  description: null,
  amount: 12597,
  approvedAmount: 12597,
  paidAmount: null,
  currency: "USD",
  status: "APPROVED",
  paidAt: null,
  bl: { blNumber: "276491350" },
};

const accounts = makePrincipal(["ACCOUNTANT"], { id: "halima", name: "Halima" });
const admin = makePrincipal(["OWNER"], { id: "ayg", name: "AYG" });

describe("accounts correction approval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (fn: (client: typeof tx) => Promise<void>) => fn(tx));
    prismaMock.paymentRequest.findUnique.mockResolvedValue(payment);
    tx.chargeCorrection.findFirst.mockResolvedValue(null);
    tx.chargeCorrection.create.mockResolvedValue({ id: "corr1" });
    tx.chargeCorrection.updateMany.mockResolvedValue({ count: 1 });
    tx.paymentRequest.update.mockResolvedValue(payment);
    tx.paymentEvent.create.mockResolvedValue({});
    prismaMock.chargeCorrection.update.mockResolvedValue({});
    prismaMock.paymentEvent.create.mockResolvedValue({});
  });

  it("lets Accounts request a void without changing the charge", async () => {
    await requestOrApplyCorrection(accounts, {
      paymentId: payment.id,
      action: "VOID",
      reason: "Duplicate detention of USD 12597",
      proposal: {},
      applyNow: false,
    });
    expect(tx.paymentRequest.update).not.toHaveBeenCalled();
    expect(tx.chargeCorrection.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "PENDING", action: "VOID", paymentId: payment.id }),
    }));
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({ summary: expect.stringMatching(/waiting for Admin/i) }));
  });

  it("blocks a second request while one is waiting", async () => {
    tx.chargeCorrection.findFirst.mockResolvedValue({ id: "corr1" });
    await expect(requestOrApplyCorrection(accounts, {
      paymentId: payment.id,
      action: "VOID",
      reason: "Duplicate detention of USD 12597",
      proposal: {},
      applyNow: false,
    })).rejects.toThrow(/already waiting/);
    expect(tx.chargeCorrection.create).not.toHaveBeenCalled();
    expect(tx.paymentRequest.update).not.toHaveBeenCalled();
  });

  it("lets an Admin apply a void directly", async () => {
    await requestOrApplyCorrection(admin, {
      paymentId: payment.id,
      action: "VOID",
      reason: "Duplicate detention of USD 12597",
      proposal: {},
      applyNow: true,
    });
    expect(tx.paymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "VOID" }),
    }));
    expect(tx.chargeCorrection.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "APPROVED" }),
    }));
  });

  it("refuses to let Accounts apply a correction directly", async () => {
    await expect(requestOrApplyCorrection(accounts, {
      paymentId: payment.id,
      action: "VOID",
      reason: "Duplicate detention of USD 12597",
      proposal: {},
      applyNow: true,
    })).rejects.toThrow(/Only an Admin/);
    expect(tx.paymentRequest.update).not.toHaveBeenCalled();
  });

  it("approves a pending void and rejects one without touching the charge", async () => {
    prismaMock.chargeCorrection.findUnique.mockResolvedValue({
      id: "corr1",
      status: "PENDING",
      action: "VOID",
      reason: "Duplicate detention of USD 12597",
      proposed: {},
      before: detention,
      payment,
    });
    await decideChargeCorrection(admin, "corr1", "APPROVE", "");
    expect(tx.paymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "VOID" }),
    }));
    tx.paymentRequest.update.mockClear();
    prismaMock.chargeCorrection.findUnique.mockResolvedValue({
      id: "corr2",
      status: "PENDING",
      action: "EDIT",
      reason: "Amount should be 12000",
      proposed: { amount: 12000 },
      before: detention,
      payment,
    });
    await decideChargeCorrection(admin, "corr2", "REJECT", "Keep the invoice");
    expect(tx.paymentRequest.update).not.toHaveBeenCalled();
    expect(prismaMock.chargeCorrection.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "REJECTED", decideNote: "Keep the invoice" }),
    }));
    await expect(decideChargeCorrection(accounts, "corr2", "APPROVE", "")).rejects.toThrow(/Only an Admin/);
  });
});
