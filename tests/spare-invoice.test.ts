import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { matchSpareInvoiceLines, parseSpareInvoiceText, spareInvoiceLineOk } from "../src/lib/spare-invoice";

const oil = {
  id: "p1",
  code: "FLT-0012",
  name: "Oil filter – Mercedes Actros",
  aliases: ["kichujio"],
  category: "Filters",
  fits: "PRIME_MOVER",
  unit: "pcs",
  costKes: 850,
  lastPoCostKes: 850,
};

describe("supplier invoice lines", () => {
  it("reads item, qty, rate and value and checks qty times rate", () => {
    const parsed = parseSpareInvoiceText(`ALI SHIDIYE
Item  Qty  Rate  Value
Oil filter Mercedes  2  850  1700
Cabin pollen filter  1  400  400
Total  2100`);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].description).toMatch(/Oil filter/);
    expect(parsed.lines[0].qty).toBe(2);
    expect(parsed.lines[0].rateKes).toBe(850);
    expect(parsed.lines[0].valueKes).toBe(1700);
    expect(parsed.lines[0].qtyRateOk).toBe(true);
    expect(parsed.totalKes).toBe(2100);
    expect(spareInvoiceLineOk(2, 850, 1600)).toBe(false);
    const csv = parseSpareInvoiceText("Oil filter Mercedes Actros,2,850,1700\nTotal,1700");
    expect(csv.lines).toHaveLength(1);
    expect(csv.lines[0].qty).toBe(2);
    expect(csv.totalKes).toBe(1700);
  });

  it("marks exact, likely and new lines and proposes the next category code", () => {
    const lines = parseSpareInvoiceText(`kichujio  2  850  1700
Oil filter Actros  1  850  850
Cabin pollen filter  1  400  400`).lines;
    const matched = matchSpareInvoiceLines(lines, [oil], ["FLT-0012", "FLT-P-0013"]);
    expect(matched[0].confidence).toBe("exact");
    expect(matched[0].partId).toBe("p1");
    expect(matched[1].confidence).toBe("likely");
    expect(matched[2].confidence).toBe("new");
    expect(matched[2].code).toMatch(/^FLT-P-\d{4}$/);
    expect(matched[2].name).toMatch(/Filter/);
    expect(matched[2].name).not.toMatch(/^Oil filter/);
  });

  it("does not treat a shared sample phrase as a likely match", () => {
    const hose = { ...oil, id: "p2", code: "HOS-B-0100", name: "Union – Invoice sample hose union", aliases: ["Invoice sample hose union"], category: "Hoses, pipes & fittings", fits: "BOTH", costKes: 150, lastPoCostKes: 150 };
    const lines = parseSpareInvoiceText("Invoice sample brake hose clip  2  90  180").lines;
    const matched = matchSpareInvoiceLines(lines, [hose], ["HOS-B-0100"]);
    expect(matched[0].confidence).toBe("new");
    expect(matched[0].code).toMatch(/^BRK-B-\d{4}$|^HOS-B-\d{4}$/);
  });

  it("keeps receipt photos on the existing invoice route and saves nothing before confirm", () => {
    const route = readFileSync("src/app/api/spares/invoice/route.ts", "utf8");
    const server = readFileSync("src/server/spare-invoice.ts", "utf8");
    expect(route).toContain("spareReceiptPhoto");
    expect(route).toContain("export async function GET");
    expect(server).toContain("previewSpareInvoice");
    expect(server.indexOf("sparePart.create")).toBeGreaterThan(server.indexOf("confirmSpareInvoice"));
    expect(server).toContain("sellPriceKes: 0");
  });
});
