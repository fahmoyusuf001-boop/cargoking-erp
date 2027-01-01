import { describe, expect, it } from "vitest";
import {
  hideSpareCost,
  nextSpareCode,
  normalizeSparePlate,
  spareDuplicateWarning,
  spareIssueIsDuplicate,
  sparePreviousIssue,
  spareRepeatLevel,
  spareSoftRepeatWarning,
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
  canSeeSpareSummaryCost,
  canSeeSpares,
  canSeeSparesSummary,
  isSparesOnlyUser,
  makePrincipal,
  officeLinks,
} from "../src/lib/permissions";
import { spareStatementPdf, spareSummaryPdf } from "../src/lib/spares-pdf";
import {
  spareCreditAgingBucket,
  spareIsSlowMoving,
  sparePeriodRange,
  spareSoldAt,
  spareSummaryFileName,
} from "../src/lib/spares-summary";
import { spareSummaryWorkbook } from "../src/lib/spares-summary-xlsx";
import ExcelJS from "exceljs";
import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("AYG AUTO SPARES rules", () => {
  it("suggests the next category code and flags a repeat issue within 14 days", () => {
    expect(nextSpareCode("Filters", ["FLT-0012", "BRK-0040"])).toBe("FLT-0013");
    expect(nextSpareCode("Brakes", ["BRK-0040"])).toBe("BRK-0041");
    expect(normalizeSparePlate("kda 200b")).toBe("KDA200B");
    const now = new Date("2027-01-08T08:00:00.000Z");
    const recent = [{ plate: "KDA 200B", partId: "p1", partCode: "FLT-0012", at: "2026-12-28T08:00:00.000Z", status: "APPROVED", invoiceNo: "AYG-DEMO-ISSUE", jobCardNo: "DEMO-JC-100" }];
    expect(spareIssueIsDuplicate(recent, "KDA200B", "p1", now, 14, "FLT-0012")).toBe(true);
    expect(spareIssueIsDuplicate(recent, "KDA200B", "p1", now, 7, "FLT-0012")).toBe(false);
    expect(spareIssueIsDuplicate([{ plate: "KDA200B", partId: "p1", at: "2026-12-20T08:00:00.000Z", status: "APPROVED" }], "KDA200B", "p1", now)).toBe(false);
    expect(sparePreviousIssue(recent, "KDA200B", "p1", now, 14, "FLT-0012")?.invoiceNo).toBe("AYG-DEMO-ISSUE");
    expect(spareDuplicateWarning({ days: 14, plate: "KDA200B", partCode: "FLT-0012", previousAt: "2026-12-28T08:00:00.000Z", invoiceNo: "AYG-DEMO-ISSUE", jobCardNo: "DEMO-JC-100" })).toContain("invoice AYG-DEMO-ISSUE");
    expect(spareDuplicateWarning({ days: 14, plate: "KDA200B", partCode: "FLT-0012", previousAt: "2026-12-28T08:00:00.000Z", invoiceNo: "AYG-DEMO-ISSUE", jobCardNo: "DEMO-JC-100" })).toContain("job card DEMO-JC-100");
    expect(spareRepeatLevel(10, 14, 60)).toBe("block");
    expect(spareRepeatLevel(30, 14, 60)).toBe("warn");
    expect(spareRepeatLevel(61, 14, 60)).toBeNull();
    expect(spareSoftRepeatWarning({ plate: "KDB351M", previousAt: "2026-12-02T09:00:00.000Z", invoiceNo: "AYG-DEMO-WARN", jobCardNo: "DEMO-JC-WARN", now: new Date("2027-01-01T09:00:00.000Z") })).toBe("KDB351M got this same part 30 days ago (02/12/2026, invoice AYG-DEMO-WARN, job card DEMO-JC-WARN)");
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
    expect(canSeeSparesSummary(clerk)).toBe(false);
    expect(canSeeSparesSummary(manager)).toBe(true);
    expect(canSeeSparesSummary(admin)).toBe(true);
    expect(canSeeSparesSummary(accounts)).toBe(true);
    expect(canSeeSpareSummaryCost(manager)).toBe(false);
    expect(canSeeSpareSummaryCost(admin)).toBe(true);
    expect(canSeeSpareSummaryCost(lead)).toBe(true);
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

  it("builds summary periods, sold dates, aging buckets, and hides profit from admin exports", async () => {
    expect(sparePeriodRange({ period: "today", today: "2027-01-01" })).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
    expect(sparePeriodRange({ period: "week", today: "2027-01-01" })).toMatchObject({ from: "2026-12-28", to: "2027-01-01" });
    expect(sparePeriodRange({ period: "month", today: "2027-01-01" })).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
    expect(sparePeriodRange({ period: "last-month", today: "2027-01-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(sparePeriodRange({ period: "custom", from: "2026-12-10", to: "2026-12-20", today: "2027-01-01" }).label).toContain("2026-12-10");
    expect(spareSoldAt({ kind: "SALE", status: "APPROVED", invoiceStatus: "AWAITING_PAYMENT", decidedAt: "2027-01-01T08:00:00.000Z" })).toBeNull();
    expect(spareSoldAt({ kind: "SALE", status: "APPROVED", invoiceStatus: "INVOICED", invoicedAt: "2026-12-18T09:00:00.000Z", decidedAt: "2026-12-18T08:00:00.000Z" })?.toISOString()).toBe("2026-12-18T09:00:00.000Z");
    expect(spareCreditAgingBucket("2027-01-08", "2027-01-01")).toBe("notDue");
    expect(spareCreditAgingBucket("2026-12-28", "2027-01-01")).toBe("d1to7");
    expect(spareCreditAgingBucket("2026-12-20", "2027-01-01")).toBe("d8to30");
    expect(spareCreditAgingBucket("2026-11-20", "2027-01-01")).toBe("d30plus");
    expect(spareIsSlowMoving(null, "2027-01-01", 3)).toBe(true);
    expect(spareIsSlowMoving("2026-12-20", "2027-01-01", 3)).toBe(false);
    expect(spareIsSlowMoving("2026-10-01", "2027-01-01", 3)).toBe(true);

    const adminSummary = {
      period: sparePeriodRange({ period: "month", today: "2027-01-01" }),
      seeCost: true,
      seeStockValue: true,
      seeProfit: false,
      seePurchases: true,
      salesKes: 1400,
      costKes: 850,
      purchasesKes: 8500,
      stockValueKes: 21900,
      payments: { cashKes: 1400, mpesaKes: 0, creditKes: 0 },
      months: [{ month: "2027-01", salesKes: 1400, costKes: 850, purchasesKes: 0, cashKes: 1400, mpesaKes: 0, creditKes: 0 }],
      purchases: [],
      aging: { notDue: 1400, d1to7: 0, d8to30: 6800, d30plus: 0 },
      agingRows: [],
      slowMoving: [{ code: "TYR-0001", name: "DEMO Slow tyre", qty: 3, lastSold: null }],
      topBySales: [{ code: "FLT-0012", name: "DEMO Oil filter", qty: 1, salesKes: 1400 }],
      topByQty: [{ code: "FLT-0012", name: "DEMO Oil filter", qty: 1, salesKes: 1400 }],
      topByProfit: [],
    };
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await spareSummaryWorkbook(adminSummary as never));
    const summaryText = book.getWorksheet("Summary")?.getSheetValues().flat().join(" ") || "";
    expect(summaryText).toContain("AYG AUTO SPARES");
    expect(summaryText).toContain("P.O Box 40155 - 80100");
    expect(summaryText).toContain("Total cost (COGS)");
    expect(summaryText).not.toContain("Total profit");
    expect(book.getWorksheet("Top profit")).toBeUndefined();

    const pdf = await spareSummaryPdf({
      periodLabel: "This month · 2027-01-01 to 2027-01-01",
      seeCost: true,
      seeProfit: false,
      seeStockValue: true,
      salesKes: 1400,
      costKes: 850,
      purchasesKes: 8500,
      stockValueKes: 21900,
      payments: { cashKes: 1400, mpesaKes: 0, creditKes: 0 },
      months: [{ month: "2027-01", salesKes: 1400, costKes: 850, purchasesKes: 0, cashKes: 1400, mpesaKes: 0, creditKes: 0 }],
      aging: { notDue: 1400, d1to7: 0, d8to30: 6800, d30plus: 0 },
      slowMoving: [{ code: "TYR-0001", name: "DEMO Slow tyre", qty: 3, lastSold: null }],
      topBySales: [{ code: "FLT-0012", name: "DEMO Oil filter", qty: 1, salesKes: 1400 }],
      topByProfit: [],
    });
    const dir = mkdtempSync(join(tmpdir(), "spares-sum-"));
    const file = join(dir, "summary.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    for (const line of SPARES_PDF_HEADER.split("\n")) expect(text).toContain(line);
    expect(text).toContain("Total sales");
    expect(text).toContain("Total cost (COGS)");
    expect(text).toContain("Top-selling parts");
    expect(text).toContain("by quantity");
    expect(text).toContain("by sales value");
    expect(text).not.toContain("Total profit");
    expect(spareSummaryFileName(adminSummary.period, "pdf")).toContain("AYG AUTO SPARES Summary");
  });
});
