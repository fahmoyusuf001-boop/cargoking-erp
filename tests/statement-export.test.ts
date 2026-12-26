import { execFileSync } from "child_process";
import { writeFileSync } from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { makePrincipal } from "../src/lib/permissions";
import { chargeLinesForStatement, statementFileName, statementLedger, type AccountingDraft } from "../src/lib/office";
import { letterheadChargesPdf, letterheadStatementPdf, matrixXlsx, plainStatementXlsx } from "../src/lib/office-export";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/flow-store", () => ({ getStatement: vi.fn(), creditsForBls: vi.fn(), listStatements: vi.fn() }));

import { getCurrentUser } from "@/lib/session";
import { getStatement } from "@/server/flow-store";
import { GET as chargesGet } from "../src/app/api/export/charges/route";

const draft = {
  cargoType: "CONTAINERIZED",
  portCfs: 1000,
  shippingAmount: 0,
  shippingCurrency: "KSH",
  kraFacilitation: 0,
  operations: 0,
  transportation: 0,
  destination: "NAIROBI",
  extraTransport: 0,
  other: [],
} satisfies AccountingDraft;

describe("statement ledger", () => {
  it("keeps one BL's charges, records a payment as a credit, and rolls the balance", () => {
    const open = chargeLinesForStatement(
      { gateInDate: "2026-12-04", entryNumber: "ENT-1", blNumber: "DEMOBL-OPEN", draft, extras: [{ label: "Detention", ksh: 500 }] },
      [{ date: "2026-12-10", reference: "RCPT-1", description: "Payment RCPT-1", amount: 400 }],
    );
    const other = chargeLinesForStatement(
      { gateInDate: "2026-12-04", entryNumber: "ENT-9", blNumber: "DEMOBL-OTHER", draft: { ...draft, portCfs: 9000 }, extras: [] },
    );
    const ledger = statementLedger(open);
    expect(ledger.rows.some((row) => row.description.includes("DEMOBL-OTHER"))).toBe(false);
    expect(other.some((row) => row.blNumber === "DEMOBL-OPEN")).toBe(false);
    expect(ledger.rows.find((row) => row.description.includes("Detention"))).toMatchObject({ debit: 500, credit: 0 });
    expect(ledger.rows.at(-1)).toMatchObject({ reference: "RCPT-1", debit: 0, credit: 400 });
    expect(ledger.balance).toBe(ledger.totalDebit - ledger.totalCredit);
    expect(ledger.rows.at(-1)?.balance).toBe(ledger.balance);
  });

  it("writes numeric KES cells, a header block, and a frozen header row", async () => {
    const lines = chargeLinesForStatement(
      { gateInDate: "2026-12-04", entryNumber: "ENT-1", blNumber: "DEMOBL-OPEN", draft, extras: [] },
    );
    const buffer = await plainStatementXlsx({
      client: "KAISH",
      from: "2026-12-01",
      to: "2026-12-31",
      generated: "2026-12-10",
      lines,
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    const sheet = book.worksheets[0];
    expect(sheet.getCell("A1").value).toBe("Client");
    expect(sheet.getCell("B1").value).toBe("KAISH");
    expect(String(sheet.getCell("B2").value)).toBe("2026-12-01 to 2026-12-31");
    expect(sheet.getCell("B3").value).toBe("2026-12-10");
    expect(sheet.getRow(5).getCell(4).value).toBe("Debit");
    let port: ExcelJS.Cell | undefined;
    sheet.eachRow((row, index) => {
      if (index <= 5) return;
      if (String(row.getCell(3).value).includes("PORT/CFS")) port = row.getCell(4);
    });
    expect(typeof port?.value).toBe("number");
    expect(port?.value).toBe(1000);
    expect(String(port?.numFmt)).toContain("KES");
    expect(sheet.views[0]?.state).toBe("frozen");
    expect(sheet.views[0]?.ySplit).toBe(5);
    const dumped = JSON.stringify(sheet.getSheetValues());
    expect(dumped).not.toMatch(/Power Beyond Cargo|letterhead/i);
    expect(statementFileName("KAISH", "2026-12-01", "2026-12-31")).toBe("Statement KAISH 2026-12-01-2026-12-31.xlsx");
  });
});

describe("statement PDFs", () => {
  it("prints a statement without the quotation letterhead", async () => {
    const buffer = await letterheadStatementPdf("Statement — KAISH — 2026-12", [{
      gateInDate: "2026-12-04",
      entryNumber: "ENT-1",
      clientLabel: "KAISH",
      consigneeName: "DEMO Consignee",
      blNumber: "DEMOBL-OPEN",
      containers: [{ size: "40FT" }, { size: "40FT" }, { size: "20FT" }],
      goodsDescription: "DEMO GOODS",
      destination: "ATHI RIVER",
      draft,
      extras: [],
    }], { client: "KAISH", period: "2026-12-01 to 2026-12-31" });
    writeFileSync("/tmp/statement-plain.pdf", buffer);
    const text = execFileSync("pdftotext", ["-layout", "/tmp/statement-plain.pdf", "-"], { encoding: "utf8" });
    expect(text).toContain("CARGOKING EXPRESS LIMITED");
    expect(text).toContain("loving memory");
    expect(text).toContain("Client: KAISH");
    expect(text).toContain("DEMOBL-OPEN 1X20FT + 2X40FT");
    expect(text).toContain("Consignee: DEMO Consignee");
    expect(text).toContain("Destination: ATHI RIVER");
    expect(text).toContain("Period: 2026-12-01 to 2026-12-31");
    expect(text).toContain("Page 1 of 1");
    expect(text).not.toMatch(/Power Beyond Cargo/);
    const charges = await letterheadChargesPdf({
      blNumber: "DEMOBL-OPEN",
      client: "KAISH",
      consignee: "DEMO Consignee",
      destination: "",
      containers: "40 DEMO",
      containerBadge: "1X40FT",
      goodsDescription: "DEMO GOODS",
      date: "2026-12-04",
      lines: [],
    });
    writeFileSync("/tmp/statement-charges.pdf", charges);
    const chargesText = execFileSync("pdftotext", ["-layout", "/tmp/statement-charges.pdf", "-"], { encoding: "utf8" });
    expect(chargesText).toContain("Statement");
    expect(chargesText).toContain("DEMOBL-OPEN 1X40FT");
    expect(chargesText).toContain("Consignee: DEMO Consignee");
    expect(chargesText).toContain("Destination: —");
    expect(chargesText).toContain("loving memory");
    expect(chargesText).not.toMatch(/Power Beyond Cargo/);
  });
});

describe("BL charges download", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(getStatement).mockReset();
  });

  it("exports Discharged/Gate In even though Excel sheet names cannot contain a slash", async () => {
    const bytes = await matrixXlsx("Discharged/Gate In", [["BL"], ["DEMOBL-OPEN"]]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    expect(book.worksheets[0]?.name).toBe("Discharged Gate In");
    expect(book.worksheets[0]?.getRow(2).getCell(1).value).toBe("Discharged/Gate In");
  });

  it("uses the same accounts check as statements and does not open the BL", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const response = await chargesGet(new Request("http://localhost/api/export/charges?bl=bl_1&format=pdf"));
    expect(response.status).toBe(403);
    expect(getStatement).not.toHaveBeenCalled();
  });
});
