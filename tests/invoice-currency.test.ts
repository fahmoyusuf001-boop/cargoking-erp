import { describe, expect, it } from "vitest";
import {
  convertInvoiceAmount,
  crossCheckFxFlags,
  detectSheetCurrency,
  fxPlausibilityWarning,
  kesHintDiffers,
  kesRateForCurrency,
} from "../src/lib/duty/invoice-currency";
import { lineGrossKg, parseNwGw, parseSizeCbm } from "../src/lib/duty/packing-weight";
import { evaluateFormula, resolveSheetFormulas } from "../src/lib/duty/sheet-formula";
import { calcDuty } from "../src/lib/duty/engine";

describe("invoice currency detection", () => {
  it("reads RMB from PRICE--RMB / AMOUNT--RMB and never treats it as USD", () => {
    const detected = detectSheetCurrency([
      ["品牌", "品名", "PRICE--RMB", "AMOUNT--RMB"],
      ["BILAL", "LED panel", 3.5, 3570],
    ]);
    expect(detected.code).toBe("CNY");
  });

  it("detects ¥, 元, USD, EUR, AED, INR and KES symbols", () => {
    expect(detectSheetCurrency([["Amount ¥"]]).code).toBe("CNY");
    expect(detectSheetCurrency([["金额 元"]]).code).toBe("CNY");
    expect(detectSheetCurrency([["FOB USD"]]).code).toBe("USD");
    expect(detectSheetCurrency([["Total EUR €"]]).code).toBe("EUR");
    expect(detectSheetCurrency([["AED amount"]]).code).toBe("AED");
    expect(detectSheetCurrency([["INR ₹"]]).code).toBe("INR");
    expect(detectSheetCurrency([["KES column"]]).code).toBe("KES");
  });

  it("converts RMB to USD and KES and derives KES per CNY from KES/USD", () => {
    const quote = convertInvoiceAmount(165702, "CNY", 7.2, 130);
    expect(quote.fobUsd).toBeCloseTo(23014.1667, 3);
    expect(quote.kesPerSource).toBeCloseTo(130 / 7.2, 6);
    expect(quote.fobKes).toBeCloseTo(165702 * (130 / 7.2), 4);
    expect(kesRateForCurrency("CNY", 130, 7.2)).toBeCloseTo(18.0556, 3);
  });

  it("warns when B6 is a USD rate on a CNY invoice or a CNY rate on a USD invoice", () => {
    expect(fxPlausibilityWarning("CNY", 130, 130, 7.2)).toMatch(/KES\/USD/);
    expect(fxPlausibilityWarning("USD", 19, 130, 0)).toMatch(/KES\/CNY/);
    expect(fxPlausibilityWarning("USD", 130, 130, 0)).toBe("");
    expect(fxPlausibilityWarning("CNY", 18.0556, 130, 7.2)).toBe("");
  });

  it("flags a sheet KES rate that differs by more than 2% from the calculator", () => {
    expect(kesHintDiffers(130, 130)).toBe(false);
    expect(kesHintDiffers(140, 130)).toBe(true);
  });
});

describe("NW/GW carton weights and formulas", () => {
  it("reads 8.7/9.5KG and 7 /7.5KG as per-carton GW", () => {
    expect(parseNwGw("8.7/9.5KG")).toEqual({ nw: 8.7, gw: 9.5, perCarton: true });
    expect(parseNwGw("7 /7.5KG")).toEqual({ nw: 7, gw: 7.5, perCarton: true });
    expect(lineGrossKg("8.7/9.5KG", 34).kg).toBeCloseTo(323, 6);
    expect(parseSizeCbm("47.5 X 17.5 X 52 CM", 773)).toBeCloseTo(33.412925, 5);
  });

  it("evaluates amount and CBM formulas without cached Excel results", () => {
    const rows = [
      ["QTY", "PRICE", "AMOUNT", "CTN", "CBM"],
      [1020, 3.5, { formula: "A2*B2" }, 34, { formula: "D2*69*20.5*50/1000000" }],
    ];
    expect(evaluateFormula("=A2*B2", rows)).toBe(3570);
    const resolved = resolveSheetFormulas(rows);
    expect(resolved[1][2]).toBe(3570);
    expect(resolved[1][4]).toBeCloseTo(2.40465, 5);
  });
});

describe("mixed-currency duty maths", () => {
  it("keeps freight in USD when FOB is in CNY and B6 is KES per CNY", () => {
    const usd = calcDuty({ fx: 130, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 }, [
      { gw: 1000, fob: 23014.17, duty: 0.25 },
    ]);
    const cny = calcDuty({
      fx: 130 / 7.2,
      freight: 3000,
      vat: 0.16,
      idf: 0.045,
      globalSpec: 0,
      mss: 1.5,
      currency: "CNY",
      fxUsd: 130,
      sourcePerUsd: 7.2,
    }, [{ gw: 1000, fob: 165702, duty: 0.25 }]);
    expect(cny.lines[0].cvKes).toBeCloseTo(usd.lines[0].cvKes, 0);
    expect(cny.lines[0].mss).toBeCloseTo(usd.lines[0].mss, 6);
    expect(cny.totals.freight).toBe(3000);
  });
});

describe("Cross Check ACD exchange-rate flags", () => {
  it("flags RMB treated as USD and a stale KES/USD rate", () => {
    const flags = crossCheckFxFlags({
      sheetFx: 130,
      sheetCurrency: "USD",
      sheetFob: 165702,
      sheetDutyKes: 2_000_000,
      calculatorFx: 130,
      invoiceCurrency: "CNY",
      invoiceAmount: 165702,
      sourcePerUsd: 7.2,
      kesPerUsd: 130,
    });
    expect(flags.some((flag) => flag.code === "invoice_currency_as_usd")).toBe(true);
    expect(flags.some((flag) => /165,702/.test(flag.msg) && /USD/.test(flag.msg))).toBe(true);
    expect(flags[0].msg).toMatch(/Rate used/);
    expect(flags[0].msg).toMatch(/Expected/);
    expect(flags[0].msg).toMatch(/Difference/);
    expect(flags[0].msg).toMatch(/KES impact/);
  });

  it("flags a CNY invoice whose ACD sheet still uses B6 ≈ 130", () => {
    const flags = crossCheckFxFlags({
      sheetFx: 130,
      sheetCurrency: "USD",
      sheetFob: 165702,
      sheetDutyKes: 500000,
      calculatorFx: 18.06,
      calculatorCurrency: "CNY",
      invoiceCurrency: "CNY",
      invoiceAmount: 165702,
      sourcePerUsd: 7.2,
      kesPerUsd: 130,
    });
    expect(flags.some((flag) => /KES\/USD|KES per CNY|treated as USD/i.test(flag.msg))).toBe(true);
  });
});
