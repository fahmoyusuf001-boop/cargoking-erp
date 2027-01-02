import { describe, expect, it } from "vitest";
import { amountMismatch, doFileStage, doRecordTab, matchesDoSearch, normaliseBl, paymentDecision, possibleDoublePayment, secondNormalPaymentBlock } from "../src/lib/office";

describe("payment request pipeline", () => {
  it("treats spaced and dashed BL numbers as the same", () => {
    expect(normaliseBl(" MEDU-123 456 ")).toBe(normaliseBl("medu123456"));
  });

  it("blocks a second normal request when one is open or paid", () => {
    expect(secondNormalPaymentBlock({ openOrPaid: true })).toMatch(/second normal request/);
    expect(secondNormalPaymentBlock({ openOrPaid: false })).toBeNull();
  });

  it("flags a near-duplicate BL and ignores the same record", () => {
    const others = [
      { id: "a", blNumber: "DEMO BL-FRESH", openOrPaid: true },
      { id: "b", blNumber: "OTHER", openOrPaid: true },
    ];
    expect(possibleDoublePayment("demobl-fresh", "self", others)).toBe(true);
    expect(possibleDoublePayment("DEMO BL-FRESH", "a", others)).toBe(false);
    expect(possibleDoublePayment("OTHER", "self", [{ id: "b", blNumber: "OTHER", openOrPaid: false }])).toBe(false);
  });

  it("shows a mismatch without treating equal amounts as different", () => {
    expect(amountMismatch(1000, 1000).mismatch).toBe(false);
    expect(amountMismatch(1000, 800)).toEqual({ mismatch: true, difference: -200 });
  });

  it("keeps a file in one D.O stage", () => {
    expect(doFileStage({})).toBe("fresh");
    expect(doFileStage({ status: "PENDING" })).toBe("approval");
    expect(doFileStage({ status: "APPROVED", paid: false })).toBe("approved");
    expect(doFileStage({ status: "APPROVED", paid: true })).toBe("status");
    expect(doFileStage({ status: "REJECTED" })).toBe("rejected");
  });

  it("moves an issued DO off D.O Status and finds it by container", () => {
    expect(doRecordTab({ doPaid: true, issued: false })).toBe("status");
    expect(doRecordTab({ doPaid: true, issued: true })).toBe("issued");
    expect(doRecordTab({ doPaid: false, issued: true })).toBe("issued");
    expect(doRecordTab({ doPaid: false, issued: false })).toBeNull();
    const row = { blNumber: "142604414717", clientLabel: "SUMMER", consigneeName: "KILIMA LIVING", destination: "ATHI RIVER", containers: [{ number: "EGSU6272785" }, { number: "TGBU6929312" }] };
    expect(matchesDoSearch("egsu6272785", row)).toBe(true);
    expect(matchesDoSearch("142604414717", row)).toBe(true);
    expect(matchesDoSearch("summer", row)).toBe(true);
    expect(matchesDoSearch("athi river", row)).toBe(true);
    expect(matchesDoSearch("other client", row)).toBe(false);
  });

  it("never treats a reject, or a missing choice, as approved", () => {
    expect(paymentDecision("reject")).toBe("reject");
    expect(paymentDecision("Reject")).toBe("reject");
    expect(paymentDecision("approve")).toBe("approve");
    expect(paymentDecision("")).toBeNull();
    expect(paymentDecision(undefined)).toBeNull();
    expect(doFileStage({ status: "REJECTED" })).toBe("rejected");
    expect(doFileStage({ status: "REJECTED", paid: true })).toBe("rejected");
  });
});
