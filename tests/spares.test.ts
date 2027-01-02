import { describe, expect, it } from "vitest";
import {
  hideSpareCost,
  nextSpareCode,
  normalizeSparePlate,
  spareBalanceToCome,
  spareBelowCostMessage,
  spareFloorCostKes,
  spareCurrentPriceLabel,
  spareCostFlags,
  spareGrossMarginPercent,
  spareHasApprovedPrice,
  spareIsLowStock,
  spareIsOutsideTruck,
  spareNeedPriceMessage,
  spareNotYetStocked,
  spareOwnerKey,
  spareTruckOwnerLine,
  spareTruckMatchesQuery,
  spareCustomerMatchesOwner,
  spareBillToName,
  spareMarginPercent,
  sparePendingPriceLabel,
  spareNeedsSellingPrice,
  sparePriceBelowCost,
  sparePriceFromMargin,
  sparePriceOverFiveTimesCost,
  spareQtyLabel,
  spareReceiveLineLabel,
  SPARE_PRICE_OVER_FIVE,
  spareDuplicateWarning,
  spareIssueIsDuplicate,
  sparePreviousIssue,
  spareRepeatLevel,
  spareSoftRepeatWarning,
  spareDueDate,
  spareInvoiceOverdue,
  sparePendingUnpaid,
  spareStatementFileName,
  SPARE_PENDING_UNPAID,
  weightedSpareCost,
  SPARES_PDF_HEADER,
  SPARES_STORE_NAME,
} from "../src/lib/spares";
import {
  canApproveSparePrice,
  canProposeSparePrice,
  canSeeSpareCost,
  canSeeSpareProfit,
  canSeeSpareStockValue,
  canSeeSpareSummaryCost,
  canSeeSpares,
  canSeeSparesSummary,
  canRequestSpareDelete,
  canShareSparePendingInvoice,
  canUseSparesAccounts,
  canCloseSpareJobCard,
  canOpenSpareJobCard,
  canWorkSpareJobCard,
  isJobCardClerk,
  isSparesOnlyUser,
  makePrincipal,
  officeLinks,
  sparesHomeTitle,
} from "../src/lib/permissions";
import {
  nextSpareFitsCode,
  spareDisplayName,
  spareExactDisplayName,
  spareFitsFromInput,
  spareFitsOptionLabel,
  spareNamesSimilar,
  spareOemOverlap,
  sparePartMatchesQuery,
  sparePartSearchRank,
  sparePartTypeAliases,
  spareTextMatches,
  SPARE_CATEGORY_SEED,
} from "../src/lib/spares-catalog";
import {
  spareInvoiceHasRecordedPayments,
  spareStockAfterReceiptDelete,
} from "../src/lib/spares-delete";
import { sparePendingInvoicePdf, spareStatementPdf, spareSummaryPdf } from "../src/lib/spares-pdf";
import {
  spareCreditAgingBucket,
  spareIsSlowMoving,
  sparePeriodRange,
  spareSoldAt,
  spareSummaryFileName,
} from "../src/lib/spares-summary";
import { spareSummaryWorkbook } from "../src/lib/spares-summary-xlsx";
import { parseSpareImportAmount, spareImportHeaderKey } from "../src/lib/spares-import";
import { readSpareImportWorkbook } from "../src/server/spares-import";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("AYG AUTO SPARES rules", () => {
  it("suggests the next category code and flags a repeat issue within 14 days", () => {
    expect(nextSpareCode("Filters", ["FLT-0012", "BRK-0040"])).toBe("FLT-0013");
    expect(nextSpareCode("Brakes", ["BRK-0040"])).toBe("BRK-0041");
    expect(nextSpareFitsCode("BRK", "TRAILER", ["BRK-0040", "BRK-T-0012"])).toBe("BRK-T-0013");
    expect(nextSpareFitsCode("FLT", "PRIME_MOVER", ["FLT-0012"])).toBe("FLT-P-0001");
    expect(spareDisplayName({ partType: "Brake lining", position: "Rear", makeModel: "BPW axle", sizeSpec: "220 mm" })).toBe("Brake lining – Rear – BPW axle – 220 mm");
    expect(spareFitsOptionLabel("PRIME_MOVER")).toBe("P (Prime mover)");
    expect(spareFitsOptionLabel("TRAILER")).toBe("T (Trailer)");
    expect(spareFitsOptionLabel("BOTH")).toBe("B (Both) – Prime mover & Trailer");
    expect(spareFitsFromInput("")).toBe("BOTH");
    expect(spareFitsFromInput("P")).toBe("PRIME_MOVER");
    expect(spareFitsFromInput("t")).toBe("TRAILER");
    expect(spareFitsFromInput("X")).toBeNull();
    expect(spareImportHeaderKey("Amount (KES)")).toBe("amount");
    expect(spareImportHeaderKey("Selling price")).toBeNull();
    expect(parseSpareImportAmount("")).toBeNull();
    expect(spareCostFlags({ costKes: 0, sellPriceKes: 1400 })).toEqual(["Cost is 0"]);
    expect(spareCostFlags({ costKes: 100, sellPriceKes: 500 })).toEqual(["Margin above 300%"]);
    expect(spareCostFlags({ costKes: 400, sellPriceKes: 800, lastPoCostKes: 1800 })[0]).toMatch(/far from last PO unit cost KES 1,800/);
    expect(spareImportHeaderKey("Make/model")).toBe("makeModel");
    expect(spareImportHeaderKey("As written on list")).toBe("alias");
    expect(spareImportHeaderKey("Alias")).toBe("alias");
    const airbag = { id: "p2", code: "SUS-B-0001", name: "Air bag", category: "Suspension", partType: "Air bag", fits: "BOTH", brand: "", shelfLocation: "S2", oemNumbers: [], aliases: ["airbag"], compatibleModels: [], makeModel: "", qty: 2 };
    const codeOnly = { ...airbag, id: "p3", code: "AIRBAG-1", name: "Cabin filter", partType: "Air cleaner", aliases: [] };
    expect(sparePartSearchRank(airbag, "airbag")).toBeGreaterThan(sparePartSearchRank(codeOnly, "airbag"));
    expect(parseSpareImportAmount("1,800")).toBe(1800);
    expect(SPARE_CATEGORY_SEED.map((item) => item.prefix)).toEqual(["FLT", "BRK", "ENG", "ELC", "TYR", "LUB", "GEN", "FST", "HOS", "AIR", "SUS", "BRG", "CON", "AXL", "CLT", "COL", "BAT", "CAB", "STR", "FUE", "TRL"]);
    expect(sparePartTypeAliases("AXL", "Differential")).toEqual(["diff"]);
    expect(sparePartTypeAliases("TRL", "Landing leg")).toEqual(["mguu"]);
    expect(spareTextMatches("Oil filter A0001802609", "a000 180-2609")).toBe(true);
    expect(spareTextMatches("kichujio", "kichujo")).toBe(true);
    expect(sparePartMatchesQuery({
      id: "p1", code: "FLT-0012", name: "Oil filter – Mercedes Actros", category: "Filters", partType: "Oil filter", fits: "PRIME_MOVER", brand: "", shelfLocation: "A1", oemNumbers: ["A0001802609"], aliases: ["kichujio"], compatibleModels: ["Mercedes Actros"], makeModel: "Mercedes Actros", qty: 6,
    }, "KDA200B", "Mercedes Actros")).toBe(true);
    expect(spareExactDisplayName("Oil filter – Mercedes Actros", "oil filter mercedes actros")).toBe(true);
    expect(spareExactDisplayName("Oil filter – Mercedes Actros", "Diesel filter – Mercedes Actros")).toBe(false);
    expect(spareNamesSimilar("Oil filter – Mercedes Actros", "Oil filter Mercedes Actros")).toBe(true);
    expect(spareOemOverlap(["A0001802609"], ["a0001802609"])).toBe(true);
    expect(spareStockAfterReceiptDelete(2, 3).ok).toBe(false);
    expect(spareInvoiceHasRecordedPayments({ payMode: "CREDIT", invoiceStatus: "INVOICED", paidKes: 100 })).toBe(true);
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
    expect(SPARE_PENDING_UNPAID).toBe("PENDING — UNPAID");
    expect(sparePendingUnpaid({ kind: "SALE", status: "APPROVED", payMode: "UNSET", invoiceStatus: "AWAITING_PAYMENT", paidKes: 0, totalKes: 2000 })).toBe(true);
    expect(sparePendingUnpaid({ kind: "SALE", status: "APPROVED", payMode: "CREDIT", invoiceStatus: "INVOICED", paidKes: 500, totalKes: 2000 })).toBe(true);
    expect(sparePendingUnpaid({ kind: "SALE", status: "APPROVED", payMode: "CREDIT", invoiceStatus: "INVOICED", paidKes: 2000, totalKes: 2000 })).toBe(false);
    expect(sparePendingUnpaid({ kind: "SALE", status: "APPROVED", payMode: "CASH", invoiceStatus: "INVOICED", paidKes: 2000, totalKes: 2000 })).toBe(false);
    expect(sparePendingUnpaid({ kind: "ISSUE", status: "APPROVED", payMode: "CREDIT", invoiceStatus: "NONE", paidKes: 0, totalKes: 2000 })).toBe(true);
    expect(sparePendingUnpaid({ kind: "ISSUE", status: "PENDING", payMode: "CREDIT", invoiceStatus: "NONE", paidKes: 0, totalKes: 2000 })).toBe(false);
  });

  it("hides cost from a clerk and keeps profit with Super Admin", () => {
    const clerk = makePrincipal(["SPARES_CLERK"]);
    const manager = makePrincipal(["OTHER"], { sparesManager: true });
    const accounts = makePrincipal(["ACCOUNTANT"]);
    const admin = makePrincipal(["OWNER"]);
    const lead = makePrincipal(["SUPER_ADMIN"]);
    expect(canUseSparesAccounts(manager)).toBe(true);
    expect(canUseSparesAccounts(accounts)).toBe(true);
    expect(canUseSparesAccounts(admin)).toBe(true);
    expect(canUseSparesAccounts(clerk)).toBe(false);
    expect(canShareSparePendingInvoice(manager)).toBe(true);
    expect(canShareSparePendingInvoice(admin)).toBe(true);
    expect(canShareSparePendingInvoice(lead)).toBe(true);
    expect(canShareSparePendingInvoice(clerk)).toBe(false);
    expect(canShareSparePendingInvoice(accounts)).toBe(false);
    expect(canSeeSpares(clerk)).toBe(true);
    expect(canSeeSpareCost(clerk)).toBe(false);
    expect(canSeeSpareCost(manager)).toBe(true);
    expect(canSeeSpareCost(accounts)).toBe(false);
    expect(canApproveSparePrice(manager)).toBe(true);
    expect(canApproveSparePrice(admin)).toBe(true);
    expect(canProposeSparePrice(clerk)).toBe(true);
    expect(canProposeSparePrice(manager)).toBe(true);
    expect(canApproveSparePrice(clerk)).toBe(false);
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
    expect(sparesHomeTitle(lead)).toBe("Admin home");
    expect(sparesHomeTitle(admin)).toBe("Admin home");
    expect(sparesHomeTitle(manager)).toBe("Manager home");
    expect(sparesHomeTitle(clerk)).toBe("Clerk home");
    expect(sparesHomeTitle(accounts)).toBe("Accounts home");
    expect(canRequestSpareDelete(clerk)).toBe(false);
    expect(canRequestSpareDelete(manager)).toBe(true);
    expect(canRequestSpareDelete(admin)).toBe(true);
    expect(isSparesOnlyUser(clerk)).toBe(true);
    expect(officeLinks(clerk).map((link) => link.label)).toEqual(["Dashboard", "AYG AUTO SPARES"]);
    expect(hideSpareCost({ code: "FLT-0012", costKes: 850, marginKes: 550 }, false)).toEqual({ code: "FLT-0012" });
  });

  it("fills a whole selling price from margin and flags received parts with no price", () => {
    expect(spareHasApprovedPrice(0)).toBe(false);
    expect(spareHasApprovedPrice(1400)).toBe(true);
    expect(sparePriceFromMargin(1800, 40)).toBe(2520);
    expect(sparePriceFromMargin(850, 64.7)).toBe(1400);
    expect(spareMarginPercent(2520, 1800)).toBe(40);
    expect(spareNeedsSellingPrice({ receivedQty: 4, sellPriceKes: 0, pendingSellPriceKes: null })).toBe(true);
    expect(spareNeedsSellingPrice({ receivedQty: 0, sellPriceKes: 0, pendingSellPriceKes: null })).toBe(false);
    expect(spareNeedsSellingPrice({ receivedQty: 4, sellPriceKes: 0, pendingSellPriceKes: 2500 })).toBe(false);
    expect(spareNeedsSellingPrice({ receivedQty: 4, sellPriceKes: 2500, pendingSellPriceKes: null })).toBe(false);
    expect(spareBalanceToCome(10000, 500)).toBe(9500);
    expect(spareQtyLabel(9500)).toBe("9,500");
    expect(spareReceiveLineLabel({ name: "Bearing – Small", code: "BRG-B-0002", qtyOrdered: 10000, qtyReceived: 500 })).toBe("Bearing – Small · BRG-B-0002 · ordered 10,000 · received 500 · balance to come 9,500");
  });

  it("blocks selling at or below cost and flags a price more than 5x cost", () => {
    const floor = spareFloorCostKes({
      stockQty: 5,
      receipts: [
        { qty: 4, unitCostKes: 1800, receivedAt: "2026-12-01T08:00:00.000Z" },
        { qty: 4, unitCostKes: 2200, receivedAt: "2026-11-01T08:00:00.000Z" },
      ],
      latestReceiptCostKes: 1800,
      partCostKes: 2000,
    });
    expect(floor).toBe(2200);
    expect(spareFloorCostKes({ stockQty: 0, receipts: [{ qty: 4, unitCostKes: 2200, receivedAt: "2026-11-01T08:00:00.000Z" }], latestReceiptCostKes: 1800 })).toBe(1800);
    expect(sparePriceBelowCost(2200, 2200)).toBe(true);
    expect(sparePriceBelowCost(2199, 2200)).toBe(true);
    expect(sparePriceBelowCost(2201, 2200)).toBe(false);
    expect(spareBelowCostMessage(1800)).toBe("Price is below cost (KES 1,800). Check for a typo.");
    expect(sparePriceFromMargin(1800, 0)).toBe(1800);
    expect(sparePriceBelowCost(sparePriceFromMargin(1800, 0), 1800)).toBe(true);
    expect(sparePriceBelowCost(sparePriceFromMargin(1800, -5), 1800)).toBe(true);
    expect(sparePriceOverFiveTimesCost(9001, 1800)).toBe(true);
    expect(sparePriceOverFiveTimesCost(9000, 1800)).toBe(false);
    expect(SPARE_PRICE_OVER_FIVE).toBe("Check: price is more than 5x cost");
    expect(spareCurrentPriceLabel(0)).toBe("No price yet");
    expect(spareCurrentPriceLabel(1400)).toBe("Current price KES 1,400");
    expect(spareGrossMarginPercent(150, 100)).toBe(33);
    expect(sparePendingPriceLabel(150, 100, true)).toBe("Pending 150 · margin 50 (33%)");
    expect(sparePendingPriceLabel(150, 100, false)).toBe("Pending 150");
    expect(spareIsLowStock({ qty: 0, reorderLevel: 0, receivedQty: 0 })).toBe(false);
    expect(spareIsLowStock({ qty: 0, reorderLevel: 2, receivedQty: 0 })).toBe(true);
    expect(spareIsLowStock({ qty: 1, reorderLevel: 2, receivedQty: 4 })).toBe(true);
    expect(spareIsLowStock({ qty: 6, reorderLevel: 4, receivedQty: 20 })).toBe(false);
    expect(spareNeedPriceMessage(1)).toBe("1 part needs a selling price");
    expect(spareNeedPriceMessage(2)).toBe("2 parts need a selling price");
    expect(spareNotYetStocked(0)).toBe(true);
    expect(spareNotYetStocked(4)).toBe(false);
    expect(spareOwnerKey(" cargoking express ltd ")).toBe("CARGOKING EXPRESS LTD");
    expect(spareIsOutsideTruck({ ownerName: "CARGOKING EXPRESS LTD" })).toBe(false);
    expect(spareIsOutsideTruck({ ownerName: "yusuf abdullahi nexus" })).toBe(false);
    expect(spareIsOutsideTruck({ ownerName: "OTHER HAULIER" })).toBe(true);
    expect(spareIsOutsideTruck({ typedPlate: true, ownerName: "CARGOKING EXPRESS LTD" })).toBe(true);
    expect(spareTruckOwnerLine("KDT071R", "CARGOKING EXPRESS LTD")).toBe("Truck: KDT071R · Owner: CARGOKING EXPRESS LTD");
    expect(spareTruckMatchesQuery("KDE 873R", "kde8")).toBe(true);
    expect(spareTruckMatchesQuery("KDE 873R", "k")).toBe(false);
    expect(spareBillToName("cargoking express ltd")).toBe("CARGOKING EXPRESS LTD");
    expect(spareCustomerMatchesOwner("DEMO Cargoking Express", "CARGOKING EXPRESS LTD")).toBe(true);
    expect(spareCustomerMatchesOwner("DEMO Outside Hauliers", "OTHER HAULIER")).toBe(false);
  });

  it("runs job cards as a guided CK/NEXUS flow", async () => {
    const {
      spareJobCardNumber,
      spareJobCurrentStep,
      spareJobNeedsCard,
      spareJobOdometerIssue,
      spareJobOdometerJumpWarn,
      spareJobSameOpenerCloser,
      spareIsConsumablePart,
      spareOldPartReady,
      sparePartsPerTenThousandKm,
    } = await import("../src/lib/spares-jobs");
    const clerk = makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true });
    const manager = makePrincipal(["OTHER"], { sparesManager: true });
    const { spareJobCardBillToOwner, spareJobPartRequestNote, SPARE_JOB_PART_ALREADY_PENDING, spareJobOldPartStatus, spareJobOldPartWaitingLine, spareJobPendingPartLine } = await import("../src/lib/spares-jobs");
    const { spareBillToName, spareCustomerMatchesOwner } = await import("../src/lib/spares");
    expect(spareJobCardNumber(2027, 1)).toBe("JC-2027-0001");
    expect(spareJobCardBillToOwner("CARGOKING EXPRESS LTD")).toBe("CARGOKING EXPRESS LTD");
    expect(spareBillToName("CARGOKING EXPRESS LTD")).toBe("CARGOKING EXPRESS LTD");
    expect(spareCustomerMatchesOwner("CARGOKING EXPRESS LTD", "CARGOKING EXPRESS LTD")).toBe(true);
    expect(spareJobCardBillToOwner("")).toBe("");
    expect(spareJobPartRequestNote({ qty: 0, sellPriceKes: 1400 })).toBe("Out of stock, receive it first");
    expect(spareJobPartRequestNote({ qty: 3, sellPriceKes: 0 })).toBe("No selling price yet, the manager must set a price");
    expect(spareJobPartRequestNote({ qty: 3, sellPriceKes: 1400 })).toBeNull();
    expect(SPARE_JOB_PART_ALREADY_PENDING).toBe("This part is already requested and waiting for approval.");
    const pendingBrake = { id: "line-1", partId: "brk", status: "PENDING", oldPartReturned: true, oldPartQty: 1 };
    const duplicateBrake = { id: "line-2", partId: "brk", status: "PENDING", oldPartReturned: false, oldPartQty: 0 };
    expect(spareJobPendingPartLine([pendingBrake], "brk")?.id).toBe("line-1");
    expect(spareJobPendingPartLine([{ ...pendingBrake, status: "APPROVED" }], "brk")).toBeNull();
    expect(spareJobOldPartStatus(pendingBrake)).toBe("Old part recorded ✓");
    expect(spareJobOldPartWaitingLine([pendingBrake, duplicateBrake])).toBeNull();
    expect(spareJobOldPartWaitingLine([duplicateBrake])?.id).toBe("line-2");
    const { spareAlreadyRequestedOnJobCard, spareJobCardOldPartLabel, spareJobCardRequestStatus } = await import("../src/lib/spares-jobs");
    const { canSeeSpareJobCardRequests } = await import("../src/lib/permissions");
    expect(spareJobCardOldPartLabel({ status: "PENDING", oldPartReturned: true })).toBe("recorded ✓");
    expect(spareJobCardOldPartLabel({ status: "PENDING", noOldPart: true, noOldPartReason: "Consumable", noOldPartApproved: false })).toBe("No old part pending");
    expect(spareJobCardOldPartLabel({ status: "PENDING" })).toBe("missing");
    expect(spareJobCardRequestStatus({ status: "PENDING" })).toBe("Waiting approval");
    expect(spareJobCardRequestStatus({ status: "APPROVED" })).toBe("Approved, ready to hand over");
    expect(spareJobCardRequestStatus({ status: "APPROVED", handedOver: true })).toBe("Handed over");
    const { spareJobCardReadyToHandOver } = await import("../src/lib/spares-jobs");
    expect(spareJobCardReadyToHandOver({ status: "APPROVED" })).toBe(true);
    expect(spareJobCardReadyToHandOver({ status: "PENDING" })).toBe(false);
    expect(spareJobCardReadyToHandOver({ status: "APPROVED", handedOverAt: new Date() })).toBe(false);
    expect(spareAlreadyRequestedOnJobCard("JC-2027-0001")).toBe("Already requested on JC-2027-0001");
    expect(canSeeSpareJobCardRequests(makePrincipal(["SPARES_CLERK"]))).toBe(true);
    expect(canSeeSpareJobCardRequests(manager)).toBe(true);
    expect(canSeeSpareJobCardRequests(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeeSpareJobCardRequests(clerk)).toBe(false);
    const { SPARE_CK_NEXUS_USE_JOB_CARD } = await import("../src/lib/spares-jobs");
    expect(SPARE_CK_NEXUS_USE_JOB_CARD).toBe("Cargoking/Nexus trucks: request parts on the job card.");
    const { readFileSync } = await import("fs");
    expect(readFileSync("src/app/(app)/spares/sales/page.tsx", "utf8")).toContain("No sales yet. Job card parts for Cargoking/Nexus trucks are Issues");
    expect(readFileSync("src/components/spare-issue-form.tsx", "utf8")).not.toContain("Open job card");
    expect(readFileSync("src/app/(app)/spares/credit/page.tsx", "utf8")).toContain("Customer balances");
    expect(readFileSync("src/app/(app)/spares/credit/page.tsx", "utf8")).toContain("Recent issues on credit");
    expect(readFileSync("src/components/spares-nav.tsx", "utf8")).toContain('href: "/spares/accounts"');
    expect(readFileSync("src/lib/permissions.ts", "utf8")).toContain("return isSparesManager(user) || can(user, \"ACCOUNTS\", \"view\")");
    expect(readFileSync("src/app/(app)/spares/accounts/page.tsx", "utf8")).toContain("Share PDF");
    expect(readFileSync("src/app/api/spares/pending/route.ts", "utf8")).toContain("sparePendingInvoicePdf");
    expect(readFileSync("src/lib/spares-pdf.ts", "utf8")).toContain("SPARE_PENDING_UNPAID");
    expect(readFileSync("src/server/spares-delete.ts", "utf8")).toContain("Only a Super Admin can decide a delete request");
    const { readdirSync } = await import("fs");
    const sparePages = readdirSync("src/app/(app)/spares", { recursive: true }).filter((name) => String(name).endsWith("page.tsx"));
    for (const name of sparePages) {
      const source = readFileSync(`src/app/(app)/spares/${name}`, "utf8");
      expect(source.includes("SparesNav") || source.includes('redirect("/tyres")') || source.includes("redirect(`/tyres/")).toBe(true);
    }
    expect(spareJobNeedsCard({ ownerName: "CARGOKING EXPRESS LTD" })).toBe(true);
    expect(spareJobNeedsCard({ ownerName: "YUSUF ABDULLAHI NEXUS" })).toBe(true);
    expect(spareJobNeedsCard({ ownerName: "OTHER HAULIER" })).toBe(false);
    expect(spareJobNeedsCard({ typedPlate: true, ownerName: "CARGOKING EXPRESS LTD" })).toBe(false);
    expect(spareJobOdometerIssue(100, 120)).toContain("at least");
    expect(spareJobOdometerJumpWarn(7000, 1000)).toBe(true);
    expect(spareIsConsumablePart("LUB-B-0001")).toBe(true);
    expect(spareIsConsumablePart("FLT-0012")).toBe(false);
    expect(spareOldPartReady({ oldPartReturned: true, oldPartQty: 1 })).toBe(true);
    expect(spareOldPartReady({ noOldPart: true, noOldPartReason: "Consumable", noOldPartApproved: false })).toBe(false);
    expect(spareOldPartReady({ noOldPart: true, noOldPartReason: "Consumable", noOldPartApproved: true })).toBe(true);
    expect(spareJobCurrentStep({
      status: "OPEN",
      findings: "",
      workDone: "",
      noPartsNeeded: false,
      partsDone: false,
      signatures: [],
      lines: [],
    })).toBe(2);
    expect(spareJobCurrentStep({
      status: "OPEN",
      findings: "Pads worn",
      workDone: "Replaced pads",
      noPartsNeeded: false,
      partsDone: false,
      signatures: [{ role: "DRIVER_HANDOVER" }],
      lines: [{ status: "PENDING", oldPartReturned: true, oldPartQty: 1 }],
    })).toBe(2);
    expect(spareJobCurrentStep({
      status: "OPEN",
      findings: "Pads worn",
      workDone: "Replaced pads",
      noPartsNeeded: false,
      partsDone: true,
      signatures: [{ role: "DRIVER_HANDOVER" }],
      lines: [{ status: "PENDING", oldPartReturned: true, oldPartQty: 1 }],
    })).toBe(3);
    expect(spareJobSameOpenerCloser("a", "a")).toBe(true);
    const { spareJobListTab, spareJobOpenFor, spareJobWaitingForAli } = await import("../src/lib/spares-jobs");
    expect(spareJobListTab("ali")).toBe("ali");
    expect(spareJobListTab("nope")).toBe("mine");
    expect(spareJobOpenFor(new Date("2027-01-01T08:00:00.000Z"), new Date("2027-01-01T08:25:00.000Z"))).toBe("25 min");
    expect(spareJobWaitingForAli({ status: "OPEN", step: 3 })).toBe(true);
    expect(spareJobWaitingForAli({ status: "OPEN", step: 4 })).toBe(true);
    expect(spareJobWaitingForAli({ status: "OPEN", step: 2 })).toBe(false);
    const { spareJobBlankPartAdvances } = await import("../src/lib/spares-jobs");
    expect(spareJobBlankPartAdvances(1, "")).toBe(true);
    expect(spareJobBlankPartAdvances(0, "")).toBe(false);
    const { readFileSync: readJobFile } = await import("fs");
    expect(readJobFile("src/components/spare-job-part-request.tsx", "utf8")).toContain("Add another part?");
    expect(readJobFile("src/components/spare-job-part-request.tsx", "utf8")).toContain("parts-done");
    expect(readJobFile("src/app/(app)/spares/jobs/[id]/page.tsx", "utf8")).not.toContain("New tyres fitted?");
    expect(readJobFile("src/components/spare-job-finish-form.tsx", "utf8")).toContain("Finish job");
    const clerkTwo = makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true });
    expect(canOpenSpareJobCard(clerkTwo)).toBe(true);
    expect(canWorkSpareJobCard(clerkTwo)).toBe(true);
    expect(sparePartsPerTenThousandKm(4, 20000)).toBe(2);
    expect(isJobCardClerk(clerk)).toBe(true);
    expect(canOpenSpareJobCard(clerk)).toBe(true);
    expect(canCloseSpareJobCard(clerk)).toBe(true);
    expect(canCloseSpareJobCard(manager)).toBe(false);
    expect(canCloseSpareJobCard(makePrincipal(["OWNER"]))).toBe(true);
    expect(canCloseSpareJobCard(makePrincipal(["OTHER"], { name: "Yard Supervisor" }), "Yard Supervisor")).toBe(true);
    expect(canSeeSpareCost(clerk)).toBe(false);
    expect(canSeeSpares(clerk)).toBe(true);
    expect(isSparesOnlyUser(clerk)).toBe(true);
    expect(sparesHomeTitle(clerk)).toBe("Job card home");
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

  it("marks a pending invoice unpaid and prints the balance", async () => {
    const pdf = await sparePendingInvoicePdf({
      kind: "ISSUE",
      plate: "KDA200B",
      ownerName: "CARGOKING EXPRESS LTD",
      customer: "CARGOKING EXPRESS LTD",
      jobCardNo: "JC-2027-0001",
      dueDate: "2027-01-08",
      totalKes: 2000,
      paidKes: 500,
      lines: [{ code: "BRK-T-0001", name: "Brake pad", qty: 1, unitPriceKes: 2000 }],
    });
    const dir = mkdtempSync(join(tmpdir(), "spares-pending-"));
    const file = join(dir, "pending.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(text).toContain("PENDING");
    expect(text).toContain("UNPAID");
    expect(text).toContain("KDA200B");
    expect(text).toContain("CARGOKING EXPRESS LTD");
    expect(text).toContain("JC-2027-0001");
    expect(text).toContain("Brake pad");
    expect(text).toContain("Paid so far");
    expect(text).toContain("Balance");
    expect(text).toContain("2027-01-08");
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

  it("reads spare part rows from an Excel import sheet", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Parts");
    sheet.addRow(["Code", "Category", "Fits", "Part type", "Position", "Make/model", "Spec", "Unit", "Amount (KES)"]);
    sheet.addRow(["", "FLT", "", "Air cleaner", "", "Isuzu FVZ", "", "pcs", 1800]);
    sheet.addRow(["", "HOS", "", "Hydraulic hose", "", "", "", "roll", ""]);
    const dir = mkdtempSync(join(tmpdir(), "spares-import-"));
    const file = join(dir, "parts.xlsx");
    writeFileSync(file, Buffer.from(await book.xlsx.writeBuffer()));
    const { readFileSync } = await import("fs");
    const rows = await readSpareImportWorkbook(readFileSync(file));
    expect(rows).toHaveLength(2);
    expect(rows[0].category).toBe("FLT");
    expect(rows[0].partType).toBe("Air cleaner");
    expect(rows[0].makeModel).toBe("Isuzu FVZ");
    expect(rows[0].amount).toBe("1800");
    expect(rows[1].partType).toBe("Hydraulic hose");
    expect(rows[1].amount).toBe("");
    expect(parseSpareImportAmount(rows[1].amount)).toBeNull();
  });

  it("reads a commented openpyxl workbook and ignores notes, drawings and extra sheets", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/comments/comment1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>
</Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);
    zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Parts" sheetId="1" r:id="rId1"/>
    <sheet name="Notes" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`);
    zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
    zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf/></cellStyleXfs>
  <cellXfs count="1"><xf/></cellXfs>
</styleSheet>`);
    zip.file("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Code</t></is></c>
      <c r="B1" t="inlineStr"><is><t>Category</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Fits</t></is></c>
      <c r="D1" t="inlineStr"><is><t>Part type</t></is></c>
      <c r="E1" t="inlineStr"><is><t>Position</t></is></c>
      <c r="F1" t="inlineStr"><is><t>Make/model</t></is></c>
      <c r="G1" t="inlineStr"><is><t>Spec</t></is></c>
      <c r="H1" t="inlineStr"><is><t>Unit</t></is></c>
      <c r="I1" t="inlineStr"><is><t>Amount (KES)</t></is></c>
    </row>
    <row r="2">
      <c r="B2" t="inlineStr"><is><t>FLT</t></is></c>
      <c r="D2" t="inlineStr"><is><t>Air cleaner</t></is></c>
      <c r="F2" t="inlineStr"><is><t>Isuzu FVZ</t></is></c>
      <c r="H2" t="inlineStr"><is><t>pcs</t></is></c>
      <c r="I2"><v>1800</v></c>
    </row>
  </sheetData>
</worksheet>`);
    zip.file("xl/worksheets/_rels/sheet1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments/comment1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/commentsDrawing1.vml"/>
</Relationships>`);
    zip.file("xl/comments/comment1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <authors><author>AYG</author></authors>
  <commentList>
    <comment ref="D2" authorId="0"><text><t>Check this part type</t></text></comment>
  </commentList>
</comments>`);
    zip.file("xl/drawings/commentsDrawing1.vml", `<?xml version="1.0" encoding="UTF-8"?>
<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
  <v:shape id="note1"><x:ClientData ObjectType="Note"><x:Row>1</x:Row><x:Column>3</x:Column></x:ClientData></v:shape>
</xml>`);
    zip.file("xl/worksheets/sheet2.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Ignore this sheet</t></is></c></row>
  </sheetData>
</worksheet>`);
    const commented = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
    const book = new ExcelJS.Workbook();
    await expect(book.xlsx.load(commented as never)).rejects.toThrow(/comments/);
    const rows = await readSpareImportWorkbook(commented);
    expect(rows).toHaveLength(1);
    expect(rows[0].category).toBe("FLT");
    expect(rows[0].partType).toBe("Air cleaner");
    expect(rows[0].makeModel).toBe("Isuzu FVZ");
    expect(rows[0].amount).toBe("1800");
    await expect(readSpareImportWorkbook(Buffer.from("not an excel file"))).rejects.toThrow("Could not read that Excel file. Save it as .xlsx and try again.");
  });
});
