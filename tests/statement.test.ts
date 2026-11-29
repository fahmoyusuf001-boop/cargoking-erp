import { describe, expect, it } from "vitest";
import { formatContainerQty } from "../src/lib/money";
import { checkStatement, parseBlMatrix, parseStatementMatrix, statementDiff, statementTotal, type StatementModel } from "../src/lib/statement";

describe("container quantity", () => {
  it("formats sizes the way the statements do", () => {
    expect(formatContainerQty("CONTAINERISED", ["40", "40"])).toBe("2X40");
    expect(formatContainerQty("CONTAINERISED", ["40", "20"])).toBe("1X20, 1X40");
    expect(formatContainerQty("LOOSE", [])).toBe("LOOSE");
    expect(formatContainerQty("MIXED", ["40"])).toBe("1X40 + LOOSE");
  });
});

describe("statement layout", () => {
  const rows = [
    ["", "", "STATEMENT FROM 01/11/2026"],
    ["CONSGINEE NAME", "ENTRY NUMBER", "BL NUMBER", "DESCRIPTION", "CNTR SIZE", "AMOUNT"],
    ["DEMO Northline", "26DEMO0000001", "DEMOBL1", "DEMO STEEL PIPES", "2X40", 700000],
    ["", "", "", "", "KISUMU", 250000],
    ["DEMO Savanna", "26DEMO0000002", "DEMOBL2", "DEMO STEEL COILS", "LOOSE", null],
    ["", "", "", "80 TONS", "TRANSPORT", 300000],
    ["", "", "", "", "PORT TIP", "ANZAL"],
    ["", "", "", "", "TOTAL WILL BE", 999],
  ];

  it("reads the consignee statement shape, including the header typo", () => {
    const parsed = parseStatementMatrix(rows);
    expect(parsed.title).toBe("STATEMENT FROM 01/11/2026");
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].containerQty).toBe("2X40");
    expect(parsed.lines[0].amount).toBe(700000);
    expect(parsed.lines[0].subrows[0]).toMatchObject({ label: "KISUMU", amount: 250000 });
    expect(parsed.lines[1].containerQty).toBe("LOOSE");
    expect(parsed.lines[1].subrows[1].status).toBe("TO_CONFIRM");
    expect(parsed.sheetTotal).toBe(999);
    expect(statementTotal(parsed.lines)).toBe(1_250_000);
  });

  it("flags the checks the money desk runs", () => {
    const parsed = parseStatementMatrix(rows);
    const checks = checkStatement({
      lines: parsed.lines,
      sheetTotal: parsed.sheetTotal,
      previous: [{ consignee: "DEMO Northline", containerQty: "2X40", commodity: "DEMO STEEL PIPES", amount: 760000 }],
      rateCard: [{ consignee: "DEMO Northline", commodity: "DEMO STEEL PIPES", containerSize: "40", amount: 350000 }],
      registered: ["DEMOBL1", "DEMOBL2", "DEMOBL3"],
      outsideTrips: [
        { blNumber: "DEMOBL1", destination: "KISUMU", covered: false },
        { blNumber: "DEMOBL9", destination: "ELDORET", covered: false },
      ],
      addons: [{ consignee: "DEMO Northline", name: "RIDGE ADD-ON" }],
    });
    const codes = checks.map((check) => check.code);
    expect(codes).toContain("PRICE_CHANGE");
    expect(codes).not.toContain("RATE_CARD");
    expect(codes).toContain("UNBILLED_REGISTERED");
    expect(codes).toContain("UNPRICED");
    expect(codes).toContain("MISSING_ADDON");
    expect(codes).toContain("TOTAL_MISMATCH");
    expect(codes).not.toContain("MISSING_OUTSIDE_NAIROBI");
    const uncovered = checkStatement({
      lines: parsed.lines,
      outsideTrips: [{ blNumber: "DEMOBL1", destination: "ELDORET", covered: false }],
    });
    expect(uncovered.map((check) => check.code)).toContain("MISSING_OUTSIDE_NAIROBI");
  });

  it("flags a BL billed twice", () => {
    const checks = checkStatement({
      lines: [
        { consignee: "A", entryNumber: "1", blNumber: "BLX", description: "GOODS", containerQty: "1X40", amount: 10, status: "PRICED", subrows: [] },
        { consignee: "A", entryNumber: "1", blNumber: "BLX", description: "GOODS", containerQty: "1X40", amount: 10, status: "PRICED", subrows: [] },
      ],
      registered: ["BLX"],
    });
    expect(checks.map((check) => check.code)).toContain("DUPLICATE_BL");
  });
});

describe("BL list import", () => {
  it("groups container rows without using live client files", () => {
    const rows = parseBlMatrix([
      ["BL Number", "Client", "Consignee", "Cargo Type", "Container Number", "Size", "Container Type", "ETA", "Description"],
      ["DEMO-BL-X", "DEMO Client", "DEMO Consignee", "Containerised", "DMOU0000001", "40", "HC", "2026-11-01", "DEMO GOODS"],
      ["DEMO-BL-Y", "DEMO Client", "DEMO Consignee", "Loose", "", "", "", "01/11/2026", "DEMO COILS"],
    ]);
    expect(rows[0]).toMatchObject({ blNumber: "DEMO-BL-X", cargoType: "CONTAINERISED", containerNumber: "DMOU0000001", size: "40" });
    expect(rows[1].cargoType).toBe("LOOSE");
    expect(rows[1].eta).toBe("2026-11-01");
  });
});

describe("statement versions", () => {
  it("lists line changes between versions", () => {
    const base: StatementModel = {
      title: "STATEMENT FROM 01/11/2026",
      clientName: "DEMO Harbour Traders Ltd",
      columns: [],
      lines: [{ consignee: "DEMO Northline", entryNumber: "E", blNumber: "DEMOBL1", description: "PIPES", containerQty: "2X40", amount: 700000, subrows: [] }],
      total: 700000,
      payments: [],
      balance: 700000,
      demo: true,
    };
    const next: StatementModel = {
      ...base,
      lines: [{ ...base.lines[0], amount: 720000, subrows: [{ label: "KISUMU", amount: 20000 }] }],
      total: 740000,
    };
    const diff = statementDiff(base, next);
    expect(diff.some((line) => line.includes("DEMOBL1"))).toBe(true);
    expect(diff.some((line) => line.includes("TOTAL WILL BE"))).toBe(true);
  });
});
