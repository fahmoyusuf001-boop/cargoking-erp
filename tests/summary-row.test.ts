import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { linesFromSheet } from "../src/lib/duty/packing";
import { deterministicRegroup, regroupPackingList, type SheetGrid } from "../src/lib/duty/packing-regroup";
import { isSummaryFooterRow } from "../src/lib/duty/summary-row";

const FOOTERS = [
  "FOB AMOUNT",
  "FOB AMOUNT (USD)",
  "FOB AMOUNT:",
  "FOB VALUE",
  "FOB TOTAL",
  "TOTAL FOB",
  "TOTAL FOB USD",
  "FOB",
  "FOB SHANGHAI",
  "CIF AMOUNT",
  "CIF VALUE",
  "TOTAL CIF",
  "CFR AMOUNT",
  "CFR VALUE",
  "CNF AMOUNT",
  "C&F AMOUNT",
  "INVOICE AMOUNT",
  "INVOICE TOTAL",
  "TOTAL INVOICE",
  "COMMERCIAL INVOICE TOTAL",
  "GRAND TOTAL",
  "NET TOTAL",
  "TOTAL AMOUNT",
  "TOTAL VALUE",
  "AMOUNT TOTAL",
  "SAY TOTAL",
  "OCEAN FREIGHT",
  "SEA FREIGHT",
  "AIR FREIGHT",
  "FREIGHT",
  "FREIGHT CHARGES",
  "INSURANCE",
  "INSURANCE CHARGES",
  "  fob   amount  ",
];

const GOODS = [
  "Printed Polyester Fabric",
  "Recycled Polyester Fiber",
  "Freight elevator control panel",
  "FOB packing clips",
  "Insurance spare parts kit",
  "Ocean freight documents pouch",
];

const INVOICE: SheetGrid = {
  name: "Commercial Invoice-",
  rows: [
    ["No.", "Description", "HS Code", "Qty", "Gross weight", "CBM", "FOB USD"],
    [1, "Printed Polyester Fabric", "54075400", 10, 1200, 4.2, 80000],
    [2, "Recycled Polyester Fiber", "55062000", 20, 2400, 6.1, 158252],
    [3, "FOB AMOUNT", "", "", "", "", 238252],
    [4, "FOB AMOUNT (USD)", "", "", "", "", 238252],
    [5, "TOTAL FOB", "", "", "", "", 238252],
    [6, "CIF VALUE", "", "", "", "", 241000],
    [7, "OCEAN FREIGHT", "", "", "", "", 2500],
    [8, "INSURANCE", "", "", "", "", 248],
    [9, "SAY TOTAL", "", "", "", "", 238252],
  ],
};

function writeExcel(file: string, rows: (string | number)[][], sheet = "Commercial Invoice-") {
  execFileSync("python3", ["-c", `
from openpyxl import Workbook
import json, sys
wb = Workbook(); ws = wb.active; ws.title = sys.argv[3]
for row in json.loads(sys.argv[2]):
    ws.append(row)
wb.save(sys.argv[1])
`, file, JSON.stringify(rows), sheet]);
}

function dutyImport(file: string) {
  const out = execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.plimport import import_packing_list
parsed = import_packing_list(sys.argv[2])
chosen = parsed.get("chosen") or {}
print(json.dumps({
    "items": [{"desc": item.get("desc"), "hs": item.get("hs"), "amount": item.get("amount")} for item in chosen.get("items") or []],
    "amount": parsed.get("totals", {}).get("amount"),
    "printed_fob": chosen.get("printed_fob"),
}))
`, "vendor/dutycalc/app", file], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}") as {
    items: { desc: string; hs: string; amount: number }[];
    amount: number;
    printed_fob: number | null;
  };
}

function looseImport(file: string) {
  const out = execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.loose import parse_packing_list
parsed = parse_packing_list(sys.argv[2])
print(json.dumps([{"desc": line.get("desc"), "gw": line.get("gw"), "cbm": line.get("cbm")} for line in parsed.get("lines") or []]))
`, "vendor/dutycalc/app", file], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "[]") as { desc: string; gw: number | null; cbm: number | null }[];
}

describe("invoice summary and footer rows", () => {
  it("skips FOB, CIF, freight, insurance and say-total labels", () => {
    for (const label of FOOTERS) {
      expect(isSummaryFooterRow(label), label).toBe(true);
    }
  });

  it("keeps real goods names, including names that mention freight, FOB or insurance", () => {
    for (const label of GOODS) {
      expect(isSummaryFooterRow(label), label).toBe(false);
    }
    expect(isSummaryFooterRow("FOB SHANGHAI", "54075400")).toBe(false);
    expect(isSummaryFooterRow("Printed Polyester Fabric", "54075400")).toBe(false);
    expect(isSummaryFooterRow("Recycled Polyester Fiber", "55062000")).toBe(false);
  });

  it("drops footer rows from the Excel packing-list reader and keeps fabric lines", () => {
    const lines = linesFromSheet(INVOICE.rows);
    expect(lines.map((line) => line.desc)).toEqual(["Printed Polyester Fabric", "Recycled Polyester Fiber"]);
    expect(lines.map((line) => line.hs)).toEqual(["54075400", "55062000"]);
    expect(lines.reduce((sum, line) => sum + line.fob, 0)).toBe(238252);
  });

  it("keeps fabric lines through standard regrouping and AI regrouping", async () => {
    const standard = deterministicRegroup([INVOICE], "invoice.xlsx");
    const standardText = standard.lines.map((line) => line.desc).join(" | ");
    expect(standardText).toMatch(/Printed Polyester Fabric/);
    expect(standardText).toMatch(/Recycled Polyester Fiber/);
    expect(standard.totals.fob).toBe(238252);
    expect(standard.lines.some((line) => /fob amount|ocean freight|insurance|say total|cif value|total fob/i.test(line.desc))).toBe(false);

    const fetchImpl = (async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            lines: [
              { desc: "Printed Polyester Fabric", hs: "54075400", ctns: 1, cbm: 4.2, kg: 1200, fob: 80000 },
              { desc: "Recycled Polyester Fiber", hs: "55062000", ctns: 1, cbm: 6.1, kg: 2400, fob: 158252 },
              { desc: "FOB AMOUNT", hs: "", ctns: 1, cbm: 0, kg: 0, fob: 0 },
            ],
            summary: "kept footer",
          }),
        },
      }],
    }), { status: 200 })) as typeof fetch;
    const ai = await regroupPackingList({
      sheets: [INVOICE],
      file: "invoice.xlsx",
      env: { OPENAI_API_KEY: "test-key" },
      fetchImpl,
    });
    const aiText = ai.lines.map((line) => line.desc).join(" | ");
    expect(aiText).toMatch(/Printed Polyester Fabric/);
    expect(aiText).toMatch(/Recycled Polyester Fiber/);
    expect(ai.totals.fob).toBe(238252);
    expect(ai.lines.some((line) => /fob amount/i.test(line.desc))).toBe(false);
  });

  it("does not import FOB AMOUNT from a Duty Calculator commercial invoice", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "duty-footer-"));
    const file = path.join(dir, "commercial-invoice.xlsx");
    writeExcel(file, [
      ["No.", "Description", "HS Code", "Qty", "GW kg", "Amount"],
      [1, "Printed Polyester Fabric", "54075400", 10, 1200, 80000],
      [2, "Recycled Polyester Fiber", "55062000", 20, 2400, 158252],
      [3, "FOB AMOUNT", "", "", "", 238252],
      [4, "FOB AMOUNT (USD)", "", "", "", 238252],
      [5, "TOTAL FOB", "", "", "", 238252],
      [6, "CIF VALUE", "", "", "", 241000],
      [7, "OCEAN FREIGHT", "", "", "", 2500],
      [8, "INSURANCE", "", "", "", 248],
      [9, "SAY TOTAL", "", "", "", 238252],
    ]);
    const parsed = dutyImport(file);
    expect(parsed.items.map((item) => item.desc)).toEqual(["Printed Polyester Fabric", "Recycled Polyester Fiber"]);
    expect(parsed.items.map((item) => item.hs)).toEqual(["54075400", "55062000"]);
    expect(parsed.amount).toBe(238252);
    expect(parsed.printed_fob).toBe(238252);
  });

  it("does not import FOB AMOUNT from a Loose Cargo packing list", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "loose-footer-"));
    const file = path.join(dir, "loose-invoice.xlsx");
    writeExcel(file, [
      ["Description", "Units", "GW kg", "CBM"],
      ["Printed Polyester Fabric", 10, 1200, 4.2],
      ["Recycled Polyester Fiber", 20, 2400, 6.1],
      ["FOB AMOUNT", "", 238252, ""],
      ["OCEAN FREIGHT", "", 2500, ""],
      ["INSURANCE", "", 248, ""],
      ["SAY TOTAL", "", 238252, ""],
    ], "Packing List");
    const lines = looseImport(file);
    expect(lines.map((line) => line.desc)).toEqual(["Printed Polyester Fabric", "Recycled Polyester Fiber"]);
    expect(lines.reduce((sum, line) => sum + (line.gw || 0), 0)).toBe(3600);
  });
});
