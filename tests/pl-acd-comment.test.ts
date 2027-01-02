import { describe, expect, it } from "vitest";
import { comparisonFromCrossCheck, matchesComparison } from "../src/lib/acd-compare";
import { packingAcdComment } from "../src/lib/pl-acd-comment";

const kingtopPl = [{ description: "STEEL PIPE", grossKg: 167840 }];
const kingtopAcd = [
  { description: "Angle steel", hsCode: "72169900", grossKg: 42000, acdFobUsd: 18000 },
  { description: "Steel pipe", hsCode: "73049000", grossKg: 41840, acdFobUsd: 19000 },
  { description: "Fabricated components", hsCode: "73089099", grossKg: 42000, acdFobUsd: 21000 },
  { description: "Equipment accessories", hsCode: "84229000", grossKg: 42000, acdFobUsd: 22000 },
];

describe("packing list vs ACD comment", () => {
  it("flags a KINGTOP packing list split across invented ACD descriptions", () => {
    const comment = packingAcdComment({ plLines: kingtopPl, acdLines: kingtopAcd, noInvoice: true });
    expect(comment).toContain("No commercial invoice.");
    expect(comment).toContain("Weights appear made up/split");
    expect(comment).toContain("STEEL PIPE");
    expect(comment).toContain("167,840 kg");
    expect(comment).toContain("4 descriptions");
  });

  it("flags a RISHUN weight drop and undeclared packing-list items", () => {
    const comment = packingAcdComment({
      noInvoice: true,
      plLines: [
        { description: "MAGNETIC IRON 不报", grossKg: 1200, undeclared: true },
        { description: "CITRUS JUICER", grossKg: 800 },
        { description: "STEEL PIPE", grossKg: 7000 },
        { description: "STEEL PLATE", grossKg: 5640 },
        { description: "STEEL COIL", grossKg: 4000 },
        { description: "STEEL BAR", grossKg: 2000 },
      ],
      acdLines: [
        { description: "STEEL PIPE", grossKg: 9000 },
        { description: "STEEL PLATE", grossKg: 7000 },
        { description: "STEEL COIL", grossKg: 4605 },
      ],
    });
    expect(comment).toContain("20,640 kg");
    expect(comment).toContain("20,605 kg");
    expect(comment).toMatch(/MAGNETIC IRON/);
    expect(comment).toMatch(/CITRUS JUICER/);
    expect(comment).toMatch(/not declared|missing from the ACD/);
  });

  it("says a matching packing list and ACD match", () => {
    const comment = packingAcdComment({
      plLines: [{ description: "STEEL PIPE", grossKg: 1000 }],
      acdLines: [{ description: "Steel pipe", grossKg: 1000 }],
    });
    expect(comment).toBe("PL and ACD match.");
  });

  it("saves a no-invoice Cross Check with the packing list comment and finds KINGTOP 7X40", () => {
    const row = comparisonFromCrossCheck({
      file: "KINGTOP 7X40FT 23.12.26 KNY-WH2026-007.pdf",
      header: {},
      lines: kingtopAcd.map((line, index) => ({
        no: index + 1,
        desc: line.description,
        hs: line.hsCode,
        inputs: { gw: line.grossKg, fob: line.acdFobUsd },
      })),
    }, {
      noInvoice: true,
      packingLines: [{ desc: "STEEL PIPE", gw: 167840 }],
      lines: kingtopAcd.map((line) => ({ desc: line.description, hs: line.hsCode, gw: line.grossKg, fob: line.acdFobUsd })),
      missingDocsReason: "Original Invoice: Not provided",
    });
    expect(row?.consignee).toBe("KINGTOP");
    expect(row?.reference).toContain("KINGTOP 7X40");
    expect(row?.estimated).toBe(true);
    expect(row?.comment).toContain("Weights appear made up/split");
    expect(matchesComparison(row!, "KINGTOP 7X40")).toBe(true);
    expect(matchesComparison(row!, "made up")).toBe(true);
  });
});
