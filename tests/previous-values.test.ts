import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { canImportPreviousValues, canSeePreviousValues } from "../src/lib/permissions";
import { acdRow, displayConsignee, idfRow, matchesPreviousQuery, parseCsv, previousContentKey, summarisePrevious, type PreviousRow } from "../src/lib/previous-values";

const row = (over: Partial<PreviousRow> = {}): PreviousRow => ({
  rowId: "PV1",
  kind: "ACD",
  recordDate: "2026-12-01",
  clientGroup: "KAISH",
  reference: "BAZAR 10X20FT",
  description: "steel roll",
  searchText: "steel roll",
  hsCode: "72107000",
  importDutyPct: 25,
  excisePct: 0,
  vatPct: 16,
  qty: 10,
  grossKg: 1000,
  netKg: null,
  fobUsd: 500,
  fobPerKgUsd: 0.5,
  customsValueUsd: 600,
  lineTaxesKes: 10000,
  templatePayableKes: 20000,
  containers: "1 x 40ft",
  sourceLabel: "BAZAR 10X20FT / file.xlsx",
  valuesFlag: "",
  correctedHs: "",
  correctedDutyPct: null,
  note: "",
  consignee: "",
  supplier: "",
  idfNo: "",
  ...over,
});

describe("previous values", () => {
  it("matches every word, an HS code with or without dots, a client and a reference", () => {
    const sample = row();
    expect(matchesPreviousQuery(sample, "steel roll")).toBe(true);
    expect(matchesPreviousQuery(sample, "steel missing")).toBe(false);
    expect(matchesPreviousQuery(sample, "7210.7000")).toBe(true);
    expect(matchesPreviousQuery(sample, "KAISH")).toBe(true);
    expect(matchesPreviousQuery(sample, "bazar")).toBe(true);
    expect(matchesPreviousQuery(sample, "Sensiki")).toBe(false);
    expect(matchesPreviousQuery(row({ description: "HANDCARFT", reference: "OTHER FILE", searchText: "handcarft" }), "Pump")).toBe(false);
    expect(matchesPreviousQuery(row({ description: "BAGS", reference: "BAG FILE", hsCode: "42021200", searchText: "bags" }), "SENSIKI 4X20FT")).toBe(false);
    expect(displayConsignee(row({ consignee: "", reference: "SENSIKI-1X40-ZHK2026020" }))).toBe("SENSIKI");
    expect(displayConsignee(row({ consignee: "Athi Stores", reference: "SENSIKI" }))).toBe("Athi Stores");
  });

  it("keeps unreliable rows out of the FOB per kg range and shows a correction", () => {
    const summary = summarisePrevious([
      row({ fobPerKgUsd: 1 }),
      row({ rowId: "PV2", fobPerKgUsd: 3, valuesFlag: "not_reliable" }),
      row({ rowId: "PV3", hsCode: "73231000", correctedHs: "7323109000", correctedDutyPct: 35, importDutyPct: 25, fobPerKgUsd: 2, description: "steel wool" }),
    ]);
    expect(summary.count).toBe(3);
    expect(summary.priced).toBe(2);
    expect(summary.minPerKg).toBe(1);
    expect(summary.maxPerKg).toBe(2);
    expect(summary.commonHs).toBe("72107000");
  });

  it("reads the seed files", () => {
    const dir = join(process.cwd(), "data/previous_values");
    const acd = parseCsv(readFileSync(join(dir, "previous_values.csv"), "utf8")).map(acdRow).filter(Boolean);
    const idf = parseCsv(readFileSync(join(dir, "previous_values_idf.csv"), "utf8")).map(idfRow).filter(Boolean);
    expect(acd).toHaveLength(1692);
    expect(idf).toHaveLength(130);
    expect(acd.filter((item) => matchesPreviousQuery(item!, "steel roll")).length).toBeGreaterThan(40);
  });

  it("treats the same kind, HS, description and reference as one record", () => {
    const left = previousContentKey(row({ reference: "BL-OK", description: "POLYESTER FIBER", hsCode: "55032000" }));
    const right = previousContentKey(row({ rowId: "OTHER", reference: "bl ok", description: "polyester fiber", hsCode: "5503.20.00", sourceLabel: "other.xlsx" }));
    expect(left).toBe(right);
    expect(previousContentKey(row({ reference: "", idfNo: "", description: "steel roll", hsCode: "72107000", fobUsd: 500, grossKg: 1000, importDutyPct: 25 })))
      .toBe(previousContentKey(row({ rowId: "PV2", reference: "", idfNo: "", description: "Steel Roll", hsCode: "72107000", fobUsd: 500, grossKg: 1000, importDutyPct: 25 })));
  });

  it("lets Customs, Accounts, the DO desk and admins look, and only an admin import", () => {
    expect(canSeePreviousValues(makePrincipal(["CUSTOMS"]))).toBe(true);
    expect(canSeePreviousValues(makePrincipal(["ACCOUNTANT"]))).toBe(true);
    expect(canSeePreviousValues(makePrincipal(["DELIVERY"]))).toBe(true);
    expect(canSeePreviousValues(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeePreviousValues(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canSeePreviousValues(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canImportPreviousValues(makePrincipal(["OWNER"]))).toBe(true);
    expect(canImportPreviousValues(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canImportPreviousValues(makePrincipal(["CUSTOMS"]))).toBe(false);
    expect(canImportPreviousValues(makePrincipal(["ACCOUNTANT"]))).toBe(false);
  });
});
