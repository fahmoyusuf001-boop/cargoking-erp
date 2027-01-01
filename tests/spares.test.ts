import { describe, expect, it } from "vitest";
import {
  hideSpareCost,
  nextSpareCode,
  normalizeSparePlate,
  spareIssueIsDuplicate,
  spareDueDate,
  spareInvoiceOverdue,
  spareStatementFileName,
  weightedSpareCost,
  SPARES_PDF_HEADER,
  SPARES_STORE_NAME,
} from "../src/lib/spares";
import {
  canApproveSparePrice,
  canSeeSpareCost,
  canSeeSpareProfit,
  canSeeSpareStockValue,
  canSeeSpares,
  isSparesOnlyUser,
  makePrincipal,
  officeLinks,
} from "../src/lib/permissions";
import { spareStatementPdf } from "../src/lib/spares-pdf";
import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("AYG AUTO SPARES rules", () => {
  it("suggests the next category code and flags a repeat issue within 7 days", () => {
    expect(nextSpareCode("Filters", ["FLT-0012", "BRK-0040"])).toBe("FLT-0013");
    expect(nextSpareCode("Brakes", ["BRK-0040"])).toBe("BRK-0041");
    expect(normalizeSparePlate("kda 200b")).toBe("KDA200B");
    const now = new Date("2027-01-08T08:00:00.000Z");
    expect(spareIssueIsDuplicate([{ plate: "KDA 200B", partId: "p1", at: "2027-01-03T08:00:00.000Z", status: "APPROVED" }], "KDA200B", "p1", now)).toBe(true);
    expect(spareIssueIsDuplicate([{ plate: "KDA200B", partId: "p1", at: "2026-12-20T08:00:00.000Z", status: "APPROVED" }], "KDA200B", "p1", now)).toBe(false);
    expect(weightedSpareCost(6, 850, 10, 900)).toBe(881);
    expect(spareDueDate("2D", "2027-01-01")).toBe("2027-01-03");
    expect(spareDueDate("1W", "2027-01-01")).toBe("2027-01-08");
    expect(spareDueDate("CUSTOM", "2027-01-01", "2027-01-20")).toBe("2027-01-20");
    expect(spareInvoiceOverdue({ payMode: "CREDIT", invoiceStatus: "INVOICED", dueDate: "2026-12-20", paidKes: 0, totalKes: 6800 }, "2027-01-01")).toBe(true);
    expect(spareInvoiceOverdue({ payMode: "CREDIT", invoiceStatus: "INVOICED", dueDate: "2026-12-20", paidKes: 6800, totalKes: 6800 }, "2027-01-01")).toBe(false);
  });

  it("hides cost from a clerk and keeps profit with Super Admin", () => {
    const clerk = makePrincipal(["SPARES_CLERK"]);
    const manager = makePrincipal(["OTHER"], { sparesManager: true });
    const accounts = makePrincipal(["ACCOUNTANT"]);
    const admin = makePrincipal(["OWNER"]);
    const lead = makePrincipal(["SUPER_ADMIN"]);
    expect(canSeeSpares(clerk)).toBe(true);
    expect(canSeeSpareCost(clerk)).toBe(false);
    expect(canSeeSpareCost(manager)).toBe(true);
    expect(canSeeSpareCost(accounts)).toBe(false);
    expect(canApproveSparePrice(manager)).toBe(false);
    expect(canApproveSparePrice(admin)).toBe(true);
    expect(canSeeSpareProfit(admin)).toBe(false);
    expect(canSeeSpareProfit(manager)).toBe(false);
    expect(canSeeSpareProfit(clerk)).toBe(false);
    expect(canSeeSpareProfit(lead)).toBe(true);
    expect(canSeeSpareStockValue(admin)).toBe(true);
    expect(canSeeSpareStockValue(lead)).toBe(true);
    expect(canSeeSpareStockValue(manager)).toBe(false);
    expect(isSparesOnlyUser(clerk)).toBe(true);
    expect(officeLinks(clerk).map((link) => link.label)).toEqual(["AYG AUTO SPARES"]);
    expect(hideSpareCost({ code: "FLT-0012", costKes: 850, marginKes: 550 }, false)).toEqual({ code: "FLT-0012" });
  });

  it("prints the store name on a customer statement", async () => {
    const pdf = await spareStatementPdf({
      customer: "DEMO Cargoking Express",
      balanceKes: 1400,
      rows: [{ at: new Date("2027-01-01T08:00:00.000Z"), ref: "KDA200B", detail: "ISSUE FLT-0012 x1", debit: 1400, credit: 0, balance: 1400 }],
    });
    const dir = mkdtempSync(join(tmpdir(), "spares-"));
    const file = join(dir, "statement.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(text).toContain(SPARES_STORE_NAME);
    for (const line of SPARES_PDF_HEADER.split("\n")) expect(text).toContain(line);
    expect(text).toContain("P.O Box 40155 - 80100");
    expect(text).toContain("Tel: 0723 838 296");
    expect(text).not.toContain("40155 - 8100");
    expect(text).not.toContain("CARGOKING EXPRESS LIMITED");
    expect(text).not.toContain("Separate spares shop");
    expect(text).toContain("DEMO Cargoking Express");
    expect(text).toContain("KDA200B");
    expect(spareStatementFileName("DEMO Cargoking Express", "2027-01-01")).toContain("AYG AUTO SPARES");
  });
});
