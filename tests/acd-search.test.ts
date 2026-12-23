import { describe, expect, it } from "vitest";
import { buildComparison } from "../src/lib/acd-compare";
import { relatedKeywords, searchComparisons, searchPastAcd } from "../src/lib/acd-search";
import type { PreviousRow } from "../src/lib/previous-values";

function past(partial: Partial<PreviousRow> & Pick<PreviousRow, "rowId" | "reference" | "description">): PreviousRow {
  return {
    kind: "ACD",
    recordDate: "2026-11-03",
    clientGroup: "KAISH",
    searchText: `${partial.reference} ${partial.description}`.toLowerCase(),
    hsCode: "84137000",
    importDutyPct: 25,
    excisePct: 0,
    vatPct: 16,
    qty: 1,
    grossKg: 800,
    netKg: 760,
    fobUsd: 1200,
    fobPerKgUsd: 1.5,
    customsValueUsd: 1400,
    lineTaxesKes: 40000,
    templatePayableKes: 90000,
    containers: "1X40FT",
    sourceLabel: partial.reference,
    valuesFlag: "",
    correctedHs: "",
    correctedDutyPct: null,
    note: "",
    consignee: "",
    supplier: "",
    idfNo: "",
    ...partial,
  };
}

describe("ACD vs Original related search", () => {
  it("drops a container size and finds SENSIKI-1X40 when SENSIKI 4X20FT has no exact match", () => {
    expect(relatedKeywords("SENSIKI 4X20FT")).toEqual(["sensiki"]);
    const rows = [
      past({ rowId: "s1", reference: "SENSIKI-1X40-ZHK2026020", description: "PUMP" }),
      past({ rowId: "s2", reference: "SENSIKI 2X40FT", description: "AIR COMPRESSOR" }),
      past({ rowId: "other", reference: "APO 10X20FT", description: "RAIL STEEL", hsCode: "73021000" }),
    ];
    const found = searchPastAcd(rows, "SENSIKI 4X20FT");
    expect(found.related).toBe(true);
    expect(found.keywords).toEqual(["sensiki"]);
    expect(found.rows.map((row) => row.reference)).toEqual(["SENSIKI-1X40-ZHK2026020", "SENSIKI 2X40FT"]);
  });

  it("matches an item keyword such as PUMPS against past ACD descriptions", () => {
    const rows = [
      past({ rowId: "p1", reference: "SENSIKI-Duty-AYG", description: "Submersible pumps" }),
      past({ rowId: "p2", reference: "SENSIKI-1X40-ZHK2026020", description: "PUMP" }),
      past({ rowId: "steel", reference: "APO 10X20FT", description: "RAIL STEEL" }),
    ];
    expect(searchPastAcd(rows, "PUMPS").rows.map((row) => row.rowId)).toEqual(["p1", "p2"]);
    expect(searchPastAcd(rows, "STEEL").rows.map((row) => row.rowId)).toEqual(["steel"]);
  });

  it("does not return unrelated rows when searching Sensiki or Pump", () => {
    const rows = [
      past({ rowId: "s1", reference: "SENSIKI-1X40-ZHK2026020", description: "PUMP", consignee: "" }),
      past({ rowId: "bad1", reference: "OTHER", description: "HANDCARFT", hsCode: "42021200" }),
      past({ rowId: "bad2", reference: "BAG FILE", description: "BAGS", hsCode: "42021200" }),
      past({ rowId: "bad3", reference: "EDGE", description: "CUTTING EDGE", hsCode: "82089000" }),
    ];
    expect(searchPastAcd(rows, "Sensiki").rows.map((row) => row.rowId)).toEqual(["s1"]);
    expect(searchPastAcd(rows, "Pump").rows.map((row) => row.rowId)).toEqual(["s1"]);
    expect(searchPastAcd(rows, "SENSIKI 4X20FT").rows.map((row) => row.rowId)).toEqual(["s1"]);
    expect(searchPastAcd(rows, "no-such-consignee").rows).toEqual([]);
  });

  it("keeps an exact container match and does not widen it", () => {
    const comparison = buildComparison({
      consignee: "APO STEEL",
      reference: "APO 10X20FT",
      lines: [{ description: "RAIL STEEL", hsCode: "73021000", grossKg: 20000, originalFobUsd: 18000, acdFobUsd: 11000 }],
    });
    const found = searchComparisons([comparison!], "APO 10X20FT");
    expect(found.related).toBe(false);
    expect(found.rows).toHaveLength(1);
  });
});
