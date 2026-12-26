import { describe, expect, it } from "vitest";
import {
  applyDeposit,
  buildReports,
  clientReceipt,
  depositReceived,
  disbursementPaid,
  facilitationPaid,
  invoiceIssued,
  linesBalance,
  openingBalance,
  tripCostPaid,
} from "../src/lib/accounts";
import { calculateDemurrage, calculateDuty, needsApproval, summariseJob } from "../src/lib/money";

describe("duty", () => {
  it("matches the blueprint example", () => {
    const duty = calculateDuty({
      customsValue: 1_000_000,
      dutyRate: 0.25,
      exciseAmount: 0,
      idfRate: 0.035,
      rdlRate: 0.02,
      vatRate: 0.16,
      vatBase: "CIF_DUTY_EXCISE",
    });
    expect(duty.importDuty).toBe(250_000);
    expect(duty.excise).toBe(0);
    expect(duty.idf).toBe(35_000);
    expect(duty.rdl).toBe(20_000);
    expect(duty.vatBaseAmount).toBe(1_250_000);
    expect(duty.vat).toBe(200_000);
    expect(duty.total).toBe(505_000);
  });

  it("includes excise in the VAT base", () => {
    const duty = calculateDuty({
      customsValue: 100_000,
      dutyRate: 0.1,
      exciseAmount: 5_000,
      idfRate: 0.035,
      rdlRate: 0.02,
      vatRate: 0.16,
      vatBase: "CIF_DUTY_EXCISE",
    });
    expect(duty.importDuty).toBe(10_000);
    expect(duty.vatBaseAmount).toBe(115_000);
    expect(duty.vat).toBe(18_400);
  });

  it("can switch the VAT base to CIF only", () => {
    const duty = calculateDuty({
      customsValue: 1_000_000,
      dutyRate: 0.25,
      exciseAmount: 0,
      idfRate: 0.035,
      rdlRate: 0.02,
      vatRate: 0.16,
      vatBase: "CIF_ONLY",
    });
    expect(duty.vat).toBe(160_000);
    expect(duty.total).toBe(465_000);
  });

  it("rounds to cents", () => {
    const duty = calculateDuty({
      customsValue: 100,
      dutyRate: 0.1,
      idfRate: 0.035,
      rdlRate: 0.02,
      vatRate: 0.16,
      vatBase: "CIF_DUTY_EXCISE",
    });
    expect(duty.idf).toBe(3.5);
    expect(duty.vat).toBe(17.6);
    expect(duty.total).toBe(33.1);
  });
});

describe("job profit", () => {
  it("matches the blueprint cost summary and keeps disbursements out of profit", () => {
    const job = summariseJob({
      disbursementsKes: 610_000,
      agencyFeesKes: 30_000,
      transportFeesKes: 200_000,
      extraTransportBilledKes: 150_000,
      tripCostsKes: 90_000,
      facilitationAbsorbedKes: 10_000,
      facilitationBilledKes: 0,
    });
    expect(job.spent).toBe(710_000);
    expect(job.billed).toBe(990_000);
    expect(job.profit).toBe(280_000);
  });

  it("counts billed facilitation as income and as cost", () => {
    const job = summariseJob({
      disbursementsKes: 0,
      agencyFeesKes: 0,
      transportFeesKes: 0,
      extraTransportBilledKes: 0,
      tripCostsKes: 0,
      facilitationAbsorbedKes: 0,
      facilitationBilledKes: 5_000,
    });
    expect(job.billed).toBe(5_000);
    expect(job.spent).toBe(5_000);
    expect(job.profit).toBe(0);
  });
});

describe("demurrage", () => {
  it("does not invent a tariff when the rate is unset", () => {
    const result = calculateDemurrage({
      startDate: "2026-11-01",
      returnDate: "2026-11-10",
      freeDays: 7,
      dailyRate: 0,
    });
    expect(result.daysCharged).toBe(2);
    expect(result.rateNeeded).toBe(true);
    expect(result.amount).toBeNull();
  });

  it("charges only the days past free time", () => {
    const result = calculateDemurrage({
      startDate: "2026-11-01",
      returnDate: "2026-11-10",
      freeDays: 7,
      dailyRate: 4_000,
    });
    expect(result.daysCharged).toBe(2);
    expect(result.amount).toBe(8_000);
  });
});

describe("journals", () => {
  it("keeps every posting balanced and the books in balance across KES and USD", () => {
    const entries = [
      { currency: "KES" as const, fxRate: 1, lines: openingBalance(250_000, "KES") },
      { currency: "USD" as const, fxRate: 129, lines: depositReceived(1_000, "BANK", "USD") },
      { currency: "KES" as const, fxRate: 1, lines: depositReceived(500_000, "MPESA", "KES") },
      { currency: "KES" as const, fxRate: 1, lines: disbursementPaid(630_000, "BANK", "KES") },
      { currency: "KES" as const, fxRate: 1, lines: tripCostPaid(57_000, "BANK", "KES") },
      { currency: "KES" as const, fxRate: 1, lines: facilitationPaid(4_000, "MPESA", "KES", false) },
      {
        currency: "KES" as const,
        fxRate: 1,
        lines: invoiceIssued({ disbursements: 630_000, agency: 30_000, transport: 120_000, facilitationRecharge: 0, vat: 24_000 }),
      },
      { currency: "KES" as const, fxRate: 1, lines: applyDeposit(500_000) },
      { currency: "KES" as const, fxRate: 1, lines: clientReceipt(304_000, "BANK", "KES") },
    ];
    for (const entry of entries) expect(linesBalance(entry.lines)).toBe(true);
    const reports = buildReports(entries);
    expect(reports.trialBalance.balanced).toBe(true);
    expect(reports.balanceSheet.balanced).toBe(true);
    expect(reports.profitAndLoss.net).toBe(30_000 + 120_000 - 57_000 - 4_000);
    const usdBank = reports.lines.find((row) => row.code === "1010");
    expect(usdBank?.debitUsd).toBe(1_000);
    expect(usdBank?.debitKes).toBe(129_000);
  });
});

describe("approval limit", () => {
  it("asks the owner when a non-owner is over the limit", () => {
    expect(needsApproval(5_001, 5_000, false)).toBe(true);
    expect(needsApproval(5_000, 5_000, false)).toBe(false);
    expect(needsApproval(9_000, 5_000, true)).toBe(false);
  });
});
