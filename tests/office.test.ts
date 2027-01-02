import { describe, expect, it } from "vitest";
import { can, canCorrectFinalDestination, canEditUpdates, makePrincipal, seesDoEntryAlert } from "../src/lib/permissions";
import {
  chargeLinesForStatement,
  dangerousCargoIssue,
  blankContainerTypeBlocks,
  containerWeightIssue,
  containerTypeIssue,
  freeDaysForTypes,
  goodsDescriptionIssue,
  pluggingReminder,
  reeferAlertDue,
  reeferPlugDays,
  storageClock,
  storageHoldLabel,
  ACCOUNTING_EXPORT_COLUMNS,
  ACCOUNTING_FIELDS,
  UPDATE_EXPORT_COLUMNS,
  accountingBreakdown,
  finalDestinationIssue,
  normalizeTown,
  statementContainerCount,
  statementDestination,
  transportRateFromTotal,
  transportTotal,
  accountingIssues,
  amountOrZero,
  buildContainerLines,
  containerSummary,
  blWithContainers,
  daysWaited,
  daysWaitedTone,
  dischargeCountIssue,
  shippingLineFromBl,
  blNumberFlag,
  blNumberIssue,
  duplicateBl,
  fieldChanges,
  invoiceSlot,
  entryNeedsDo,
  isDischarged,
  sortEntryFirst,
  updatesStage,
  isAutoMovedToDischarged,
  isPriority,
  isoContainerWarning,
  missingInvoices,
  sortAwaiting,
  pendingEntryHeading,
  updatesExportHasMoney,
} from "../src/lib/office";

describe("Updates auto-move after ETA + 2 days", () => {
  it("moves a file with no discharge date to Discharged/Gate In once ETA is 2 days past", () => {
    const today = "2026-12-26";
    expect(updatesStage({ today, eta: "2027-01-02" })).toBe("vessel");
    expect(updatesStage({ today, eta: "2026-12-25" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-31" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-24" })).toBe("gate");
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-24" })).toBe(true);
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-24", dischargeDate: "2026-12-25" })).toBe(false);
    expect(updatesStage({ today, eta: "2026-12-24", dischargeDate: "2026-12-25" })).toBe("gate");
    expect(updatesStage({ today, eta: "2026-12-28" })).toBe("discharge");
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-28" })).toBe(false);
    expect(daysWaited(null, today)).toBeNull();
    expect(daysWaited("", today)).toBeNull();
  });
});

describe("Updates stages", () => {
  it("puts each file on one Updates tab from the ETA, a container discharge, and the entry number", () => {
    const today = "2026-12-11";
    expect(updatesStage({ today })).toBe("all");
    expect(updatesStage({ today, eta: "2026-12-28" })).toBe("vessel");
    expect(updatesStage({ today, eta: "2026-12-17" })).toBe("vessel");
    expect(updatesStage({ today, eta: "2026-12-16" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-12" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-11" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-01" })).toBe("gate");
    expect(updatesStage({ today, eta: "2026-12-09" })).toBe("gate");
    expect(updatesStage({ today, eta: "2026-12-10" })).toBe("discharge");
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-09" })).toBe(true);
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-10" })).toBe(false);
    expect(isAutoMovedToDischarged({ today, eta: "2026-12-09", dischargeDate: "2026-12-10" })).toBe(false);
    expect(updatesStage({ today, eta: "2026-12-16" })).toBe("discharge");
    expect(updatesStage({ today, eta: "2026-12-28", gateInDate: "2026-12-02" })).toBe("vessel");
    expect(updatesStage({ today, eta: "2026-12-01", dischargeDate: "2026-12-10" })).toBe("gate");
    expect(updatesStage({ today, entryNumber: "26MBAIM0001", dischargeDate: "2026-12-01", gateInDate: "2026-12-02" })).toBe("registered");
    expect(updatesStage({ today, entryNumber: "   ", dischargeDate: "2026-12-01" })).toBe("gate");
    expect(pendingEntryHeading("CNT/PORT CLEARANCE")).toBe("PENDING ENTRY CNT/PORT CLEARANCE");
    expect(pendingEntryHeading("MCT")).toBe("PENDING ENTRY MCT");
    expect(pendingEntryHeading("OTHER", "Kilindini")).toBe("PENDING ENTRY Kilindini");
    expect(UPDATE_EXPORT_COLUMNS.at(-1)).toBe("Final Destination Town");
    expect(daysWaited("2026-12-01", "2026-12-11")).toBe(10);
    expect(daysWaitedTone(2)).toBeNull();
    expect(daysWaitedTone(3)).toBe("amber");
    expect(daysWaitedTone(5)).toBe("red");
    expect(daysWaited(null, "2026-12-11")).toBeNull();
    expect(dischargeCountIssue("DISCHARGED", 3, ["2026-12-01", "2026-12-02", "", ""])).toBe("You said 3 discharged but filled 2 container dates.");
    expect(dischargeCountIssue("DISCHARGED", 5, ["2026-12-01"])).toBe("How many discharged cannot be more than the 1 container on this BL.");
    expect(dischargeCountIssue("NONE_DISCHARGED", null, ["", ""])).toBeNull();
    expect(dischargeCountIssue("NONE_DISCHARGED", null, ["2026-12-01"])).toMatch(/blank/);
    expect(dischargeCountIssue("DISCHARGED", 2, ["2026-12-01", "2026-12-03"])).toBeNull();
    expect(shippingLineFromBl("OOLU2341973069")).toBe("OOCL");
    expect(shippingLineFromBl("COSU1234567")).toBe("COSCO");
    expect(shippingLineFromBl("ONEY1234567")).toBe("ONE");
    expect(shippingLineFromBl("GGZ3320040")).toBeNull();
    expect(shippingLineFromBl("277748571")).toBeNull();
    expect(shippingLineFromBl("CSX123")).toBeNull();
  });

  it("alerts the delivery order team until DO Paid, and puts those files first", () => {
    expect(entryNeedsDo({ entryNumber: "26MBAIM0001", doPaid: false })).toBe(true);
    expect(entryNeedsDo({ entryNumber: "26MBAIM0001", doPaid: true })).toBe(false);
    expect(entryNeedsDo({ entryNumber: "  ", doPaid: false })).toBe(false);
    const rows = sortEntryFirst([
      { blNumber: "A", entryAlert: false },
      { blNumber: "B", entryAlert: true },
      { blNumber: "C", entryAlert: false },
    ]);
    expect(rows.map((row) => row.blNumber)).toEqual(["B", "A", "C"]);
    expect(seesDoEntryAlert(makePrincipal(["DELIVERY"]))).toBe(true);
    expect(seesDoEntryAlert(makePrincipal(["OWNER"]))).toBe(true);
    expect(seesDoEntryAlert(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(seesDoEntryAlert(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canEditUpdates(makePrincipal(["OWNER"]))).toBe(true);
    expect(canEditUpdates(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canEditUpdates(makePrincipal(["UPDATES"], { updatesEditor: true }))).toBe(true);
    expect(canEditUpdates(makePrincipal(["UPDATES"]))).toBe(false);
    expect(canCorrectFinalDestination(makePrincipal(["OWNER"]))).toBe(true);
    expect(canCorrectFinalDestination(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canCorrectFinalDestination(makePrincipal(["UPDATES"]))).toBe(true);
    expect(canCorrectFinalDestination(makePrincipal(["ACCOUNTANT"]))).toBe(true);
  });
});

describe("container lines", () => {
  it("builds one pre-sized line per container", () => {
    const lines = buildContainerLines(3, "40FT");
    expect(lines).toHaveLength(3);
    expect(lines.every((line) => line.size === "40FT")).toBe(true);
    expect(containerSummary(lines)).toBe("3X40FT");
  });

  it("summarises mixed sizes", () => {
    expect(containerSummary([{ size: "40FT" }, { size: "40FT" }, { size: "20FT" }])).toBe("1X20FT + 2X40FT");
    expect(containerSummary([{ size: "40'" }, { size: "40ft" }, { size: "40" }])).toBe("3X40FT");
    expect(containerSummary([{ size: "20" }])).toBe("1X20FT");
    expect(containerSummary([{ size: "40FT", containerType: "HIGH_CUBE" }, { size: "40HQ" }])).toBe("2X40HC");
    expect(containerSummary([{ size: "" }, { size: "" }, { size: "" }])).toBe("3 CONT");
    expect(containerSummary([])).toBe("");
    expect(blWithContainers("12345678", [{ size: "40FT" }, { size: "40" }, { size: "40ft" }, { size: "40'" }, { size: "40FT" }, { size: "40FT" }])).toBe("12345678 6X40FT");
    expect(blWithContainers("123456", [{ size: "20FT" }])).toBe("123456 1X20FT");
    expect(blWithContainers("LOOSE1", [])).toBe("LOOSE1");
  });

  it("warns on a non-ISO container number and still allows it", () => {
    expect(isoContainerWarning("MSCU1234567")).toBeNull();
    expect(isoContainerWarning("msku1234567")).toBeNull();
    expect(isoContainerWarning("ABC123")).toMatch(/4 letters/);
    expect(isoContainerWarning("")).toBeNull();
  });
});

describe("BL identity and discharge", () => {
  it("rejects a duplicate BL number ignoring case", () => {
    expect(duplicateBl(["DEMOBL11001", "Other"], "demobl11001")).toBe(true);
    expect(duplicateBl(["DEMOBL11001"], "DEMOBL11002")).toBe(false);
    expect(duplicateBl(["DEMOBL11001"], "DEMOBL11001", "DEMOBL11001")).toBe(false);
    expect(duplicateBl(["142650592941"], "142650592941")).toBe(true);
    expect(duplicateBl([], "142650592941")).toBe(false);
    expect(duplicateBl(["ELONG"], "OOLU8883186530", "ELONG")).toBe(false);
    expect(blNumberIssue("ELONG", "ELONG", "KAISH")).toBe("BL number cannot be the same as the consignee or client name");
    expect(blNumberIssue("kaish", "ELONG", "KAISH")).toBe("BL number cannot be the same as the consignee or client name");
    expect(blNumberIssue("ELONG.", "Elong", "ORIENT")).toBe("BL number cannot be the same as the consignee or client name");
    expect(blNumberIssue("ELONG", "Northline", "KAISH")).toBe("Enter a valid Bill of Lading number (must include numbers, at least 5 characters)");
    expect(blNumberIssue("AB1", "Northline", "KAISH")).toBe("Enter a valid Bill of Lading number (must include numbers, at least 5 characters)");
    expect(blNumberIssue("OOLU 8883186530", "Northline", "KAISH")).toBe("Enter a valid Bill of Lading number (must include numbers, at least 5 characters)");
    expect(blNumberIssue("OOLU8883186530", "ELONG", "KAISH")).toBeNull();
    expect(blNumberIssue("140657452498", "ELONG", "KAISH")).toBeNull();
    expect(blNumberIssue("MEDU/12345", "ELONG", "KAISH")).toBeNull();
    expect(blNumberIssue("COSU-1234567", "ELONG", "KAISH")).toBeNull();
    expect(blNumberFlag("ELONG", "ELONG", "KAISH")?.text).toBe("BL looks invalid — matches consignee");
    expect(blNumberFlag("ELONG", "Northline", "KAISH")?.text).toBe("BL missing digits");
    expect(blNumberFlag("OOLU8883186530", "ELONG", "KAISH")).toBeNull();
    expect(fieldChanges(
      { "BL number": "ELONG", Consignee: "ELONG", Client: "KAISH", Vessel: "LADY JANE", Voyage: "LDJN20266868", "Description of Goods": "GHGG" },
      { "BL number": "OOLU8883186530", Consignee: "ELONG", Client: "KAISH", Vessel: "LADY JANE", Voyage: "LDJN20266868", "Description of Goods": "Green coffee" },
    )).toEqual(["BL number: ELONG -> OOLU8883186530", "Description of Goods: GHGG -> Green coffee"]);
    expect(goodsDescriptionIssue("")).toMatch(/required/);
    expect(goodsDescriptionIssue("x".repeat(301))).toMatch(/300/);
    expect(goodsDescriptionIssue("Steel coils")).toBeNull();
    expect(dangerousCargoIssue("", "")).toMatch(/Yes or No/);
    expect(dangerousCargoIssue("yes", "")).toMatch(/IMDG class is required/);
    expect(dangerousCargoIssue("yes", "3")).toBeNull();
    expect(freeDaysForTypes(["GENERAL"], true)).toBe(0);
    expect(freeDaysForTypes(["OPEN_TOP"], false)).toBe(0);
    expect(freeDaysForTypes(["REEFER"], false)).toBe(0);
    expect(freeDaysForTypes(["FLAT_RACK"], false)).toBe(0);
    expect(freeDaysForTypes(["TANK"], false)).toBe(0);
    expect(freeDaysForTypes(["HIGH_CUBE"], false)).toBe(5);
    expect(freeDaysForTypes(["GENERAL", "REEFER"], false)).toBe(0);
    expect(containerTypeIssue("")).toBe("Select a container type.");
    expect(containerTypeIssue("OPEN_TOP")).toBeNull();
    expect(blankContainerTypeBlocks("", "new")).toBe(true);
    expect(blankContainerTypeBlocks("OPEN_TOP", "new")).toBe(false);
    expect(blankContainerTypeBlocks("", "")).toBe(false);
    expect(blankContainerTypeBlocks("", "GENERAL")).toBe(true);
    expect(containerWeightIssue("", true)).toBe("Weight (KG) is required for every container");
    expect(containerWeightIssue("0", true)).toMatch(/positive/);
    expect(containerWeightIssue("-2", true)).toMatch(/positive/);
    expect(containerWeightIssue("abc", true)).toMatch(/positive/);
    expect(containerWeightIssue("26800", true)).toBeNull();
    expect(containerWeightIssue("", false)).toBeNull();
    expect(storageClock("2026-12-10", "2026-12-10", 0)).toMatchObject({ daysLeft: 0, tone: "red" });
    expect(reeferPlugDays("2026-12-08", "2026-12-10")).toBe(2);
    expect(reeferAlertDue(0)).toBe(false);
    expect(reeferAlertDue(1)).toBe(true);
    expect(pluggingReminder(true, 0)).toMatch(/not recorded/);
    expect(pluggingReminder(true, 100)).toBeNull();
    expect(storageHoldLabel({ dangerous: true, openTop: false })).toBe("No free days - Dangerous");
    expect(storageHoldLabel({ dangerous: false, openTop: true })).toBe("No free days - Open Top");
  });

  it("marks ETA due or past, with no gate in, as priority", () => {
    expect(isPriority("2026-12-10", null, "2026-12-10")).toBe(true);
    expect(isPriority("2026-12-09", "", "2026-12-10")).toBe(true);
    expect(isPriority("2026-12-11", null, "2026-12-10")).toBe(false);
    expect(isPriority("2026-12-01", "2026-12-10", "2026-12-10")).toBe(false);
    expect(isDischarged("2026-12-10")).toBe(true);
    expect(isDischarged(null)).toBe(false);
  });

  it("sorts priority awaiting files first", () => {
    const sorted = sortAwaiting([
      { blNumber: "LATER", eta: "2026-12-20", priority: false },
      { blNumber: "OLD", eta: "2026-12-01", priority: true },
      { blNumber: "TODAY", eta: "2026-12-10", priority: true },
    ]);
    expect(sorted.map((row) => row.blNumber)).toEqual(["OLD", "TODAY", "LATER"]);
  });
});

describe("accounting money", () => {
  const base = {
    cargoType: "CONTAINERIZED" as const,
    portCfs: 0,
    shippingAmount: 100,
    shippingCurrency: "USD" as const,
    kraFacilitation: 0,
    operations: 0,
    transportation: 1000,
    destination: "NAKURU",
    extraTransport: 500,
    other: [{ description: "Waiting charge", amount: 200 }],
    fxRate: 135,
  };

  it("converts USD shipping at 135 and totals in KSH", () => {
    const result = accountingBreakdown(base);
    expect(result.shippingKsh).toBe(13500);
    expect(result.totalKsh).toBe(13500 + 1000 + 500 + 200);
    expect(result.lines.find((line) => line.key === "shipping")).toMatchObject({ currency: "USD", original: 100, ksh: 13500 });
  });

  it("treats an empty amount as zero", () => {
    expect(amountOrZero("")).toBe(0);
    expect(amountOrZero(null)).toBe(0);
    expect(amountOrZero("1,250.5")).toBe(1250.5);
  });

  it("requires a final destination town and totals transport from the per-container rate", () => {
    expect(finalDestinationIssue("")).toBe("Final Destination Town is required — choose a city from Transport");
    expect(normalizeTown("  athi   river ")).toBe("ATHI RIVER");
    expect(statementContainerCount(19)).toBe(19);
    expect(statementContainerCount(0)).toBe(1);
    expect(transportTotal(120000, 19)).toBe(2280000);
    expect(transportRateFromTotal(2280000, 19)).toBe(120000);
    expect(transportRateFromTotal(1000, 19, null)).toBe(52.63);
    expect(statementDestination("ATHI RIVER", "NAIROBI")).toBe("ATHI RIVER");
    expect(statementDestination("", "NAKURU")).toBe("NAKURU");
    expect(statementDestination("MOMBASA", "ATHI RIVER")).toBe("MOMBASA");
    const priced = accountingBreakdown({ ...base, transportation: 2280000, transportPerContainer: 120000, containerCount: 19, destination: "ATHI RIVER" });
    expect(priced.lines.find((line) => line.key === "transportation")?.label).toContain("19 × KSH 120,000");
    expect(priced.totalKsh).toBe(13500 + 2280000 + 500 + 200);
  });

  it("requires port/CFS for loose cargo and extra transport outside Nairobi", () => {
    expect(accountingIssues({ ...base, cargoType: "LOOSE", portCfs: 0 }).join(" ")).toMatch(/PORT\/CFS/);
    expect(accountingIssues({ ...base, extraTransport: 0 }).join(" ")).toMatch(/EXTRA TRANSPORT/);
    expect(accountingIssues({ ...base, destination: "Nairobi", extraTransport: 0, cargoType: "CONTAINERIZED" }, { shipping: true })).toEqual([]);
    const nairobi = accountingBreakdown({ ...base, destination: "NAIROBI" });
    expect(nairobi.lines.some((line) => line.key === "extraTransport")).toBe(false);
    expect(nairobi.totalKsh).toBe(13500 + 1000 + 200);
  });

  it("requires an invoice only when a flagged amount is above zero", () => {
    expect(ACCOUNTING_FIELDS.find((field) => field.key === "portCfs")?.requiresAttachment).toBe(true);
    expect(ACCOUNTING_FIELDS.find((field) => field.key === "shipping")?.requiresAttachment).toBe(true);
    expect(ACCOUNTING_FIELDS.find((field) => field.key === "operations")?.requiresAttachment).toBe(false);
    expect(invoiceSlot("shipping")).toBe("invoice:shipping");
    expect(missingInvoices(base, { portCfs: true }).map((item) => item.key)).toEqual(["shipping"]);
    expect(accountingIssues(base, {}).join(" ")).toMatch(/Invoice required for SHIPPING CHARGES/);
    expect(accountingIssues({ ...base, shippingAmount: 0, portCfs: 0 }, {}).some((issue) => issue.startsWith("Invoice required"))).toBe(false);
    expect(missingInvoices({ ...base, portCfs: 8000 }, { shipping: true }).map((item) => item.key)).toEqual(["portCfs"]);
  });
});

describe("plugging charge statement line", () => {
  it("is its own line with the invoice reference and both currencies", () => {
    const lines = chargeLinesForStatement(
      {
        gateInDate: "2026-12-10",
        entryNumber: "ENT1",
        blNumber: "BL1",
        goodsDescription: "Frozen fish",
        draft: {
          cargoType: "CONTAINERIZED",
          portCfs: 0,
          shippingAmount: 0,
          shippingCurrency: "KSH",
          kraFacilitation: 0,
          operations: 0,
          transportation: 0,
          destination: "NAIROBI",
          extraTransport: 0,
          other: [],
        },
        extras: [{ label: "Plugging charges (CFS/KPA)", ksh: 500, invoiceRef: "plug.pdf", sideBySide: "USD 3.70 · KSh 500.00" }],
      },
    );
    const plug = lines.find((line) => line.description.includes("Plugging charges (CFS/KPA)"));
    expect(plug?.description).toContain("plug.pdf");
    expect(plug?.description).toContain("USD 3.70 · KSh 500.00");
    expect(plug?.debit).toBe(500);
  });
});

describe("exports stay inside the role", () => {
  it("updates columns never include money", () => {
    expect(updatesExportHasMoney(UPDATE_EXPORT_COLUMNS)).toBe(false);
    expect(updatesExportHasMoney(ACCOUNTING_EXPORT_COLUMNS)).toBe(true);
  });

  it("an updates user cannot see accounts", () => {
    const updates = makePrincipal(["UPDATES"]);
    const accounts = makePrincipal(["ACCOUNTANT"]);
    expect(can(updates, "ACCOUNTS", "view")).toBe(false);
    expect(can(updates, "CLEARING", "edit")).toBe(true);
    expect(can(accounts, "ACCOUNTS", "edit")).toBe(true);
  });
});
