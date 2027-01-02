import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    billOfLading: { findUnique: vi.fn(), findMany: vi.fn() },
    fieldLoading: { create: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
    fieldLoadingTruck: { update: vi.fn(), findMany: vi.fn(async () => []) },
    fieldGatePass: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), delete: vi.fn(), update: vi.fn() },
    driver: { create: vi.fn(), update: vi.fn() },
    fieldGateTruckChange: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    fieldDoFollowUp: { create: vi.fn() },
    officeAlert: { updateMany: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), createMany: vi.fn() },
    user: { findMany: vi.fn() },
    truck: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    fuelCompany: { findMany: vi.fn(async () => []) },
    fuelRecord: { findMany: vi.fn(async () => []) },
    container: { findMany: vi.fn(async () => []) },
    ownFleetReservation: { findUnique: vi.fn(async () => null) },
    setting: { findUnique: vi.fn(async () => null) },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));

import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { alreadyLoadedIssue, awaitingPdfSections, blLastDigits, confirmLoadingIssues, containerSelectionIssue, containerSummary, containerSummaryParts, containerWeightLabel, daysSinceDo, deliveredCovered, displayBlNumber, doIssued, doIssuedOnDeliveryTab, driverPhoneDisplay, driverTelHref, entryRegistered, fieldClearancePlace, fieldConsigneeName, fieldDriverPhone, fieldLoadPack, fieldLoadingTab, fieldPdfColumnWidths, fieldPdfFontSize, fieldPdfTitle, fieldRowMatches, fieldShippingLine, fieldTripMismatch, fieldYardMatches, fieldYardTabs, followUpIssues, gatePassConsigneeLabel, gatePassFileName, gatePassLocationLabel, gatePassReference, isOtherTruck, loadCovered, loadedByChoice, loadingEligible, loadingLate, matchListedTruck, missingPiece, nextFieldPanel, normalizeOtherTruckPlate, openContainerNumbers, otherTruckPlateIssue, plannedCovered, queueBucket, splitContainerWeightLabel, truckChoiceIssue, truckRecordText, trucksFromFields, unregisteredTruckIssue, undoLoadingIssue, waitingSince } from "@/lib/field-loading";
import { GATE_PASS_TITLE, gatePassPdf } from "@/lib/gate-pass-pdf";
import { FIELD_PDF_PAGE, fieldLoadingPdf, layoutContainerPieces } from "@/lib/field-loading-pdf";
import { PDFDocument } from "pdf-lib";
import { doRecordTab } from "@/lib/office";
import { canConfirmFieldLoading, canEditFieldLoading, canSeeFieldLoading, canUndoFieldLoading, makePrincipal } from "@/lib/permissions";
import { confirmFieldLoading, confirmGateOut, decideGateTruckChange, editFieldLoading, logDoFollowUp, requestGateTruckChange, undoFieldLoading } from "@/server/field-loading";

const ready = {
  id: "bl1",
  blNumber: "BL100",
  entryStatus: "REGISTERED",
  officeEntryNumber: "26NBO100",
  dischargeDate: new Date("2026-12-01T12:00:00.000Z"),
  doRecord: { issued: true, issuedAt: new Date("2026-12-10T12:00:00.000Z") },
  fieldLoadings: [] as { lines: { containerNumber: string }[] }[],
  containers: [{ number: "TEMU1", dischargeDate: new Date("2026-12-01T12:00:00.000Z"), gatedInDate: null }],
};

describe("field loading eligibility", () => {
  it("needs a registered entry and a D.O. on the Delivery Order issued list, and stops once loaded", () => {
    const onTab = { issued: true, dischargeDate: "2026-12-01" };
    expect(entryRegistered({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100" })).toBe(true);
    expect(entryRegistered({ entryStatus: "REGISTERED", officeEntryNumber: "  " })).toBe(false);
    expect(doRecordTab({ doPaid: true, issued: true })).toBe("issued");
    expect(doIssuedOnDeliveryTab(onTab)).toBe(true);
    expect(doIssuedOnDeliveryTab({ issued: true })).toBe(false);
    expect(doIssued({ issued: false })).toBe(false);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", loaded: false, ...onTab })).toBe(true);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", loaded: true, ...onTab })).toBe(false);
    expect(loadingEligible({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "", loaded: false, ...onTab })).toBe(false);
    expect(loadingEligible({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO100", issued: false, dischargeDate: "2026-12-01", loaded: false })).toBe(false);
  });

  it("puts a file with only one of entry or D.O. on Awaiting, including old files", () => {
    const board = { dischargeDate: "2020-06-01" };
    const entryOnly = { entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: false, loaded: false };
    const doOnly = { entryStatus: "NOT_REGISTERED", officeEntryNumber: "", issued: true, loaded: false, ...board };
    expect(queueBucket(entryOnly)).toBe("awaiting");
    expect(missingPiece(entryOnly)).toBe("do");
    expect(queueBucket(doOnly)).toBe("awaiting");
    expect(missingPiece(doOnly)).toBe("entry");
    expect(queueBucket({ entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: true, loaded: false, ...board })).toBe("pending");
    expect(queueBucket({ entryStatus: "REGISTERED", officeEntryNumber: "20NBO1", issued: true, loaded: true, ...board })).toBe("delivered");
    expect(queueBucket({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "", issued: true, loaded: false })).toBe("out");
    expect(waitingSince({ ...doOnly, issuedAt: "2020-06-04", entryRegisteredAt: null })).toBe("2020-06-04");
    expect(waitingSince({ ...entryOnly, entryRegisteredAt: "2020-01-02", issuedAt: "2020-06-04" })).toBe("2020-01-02");
  });

  it("counts days since the D.O. and highlights only after two days", () => {
    expect(daysSinceDo("2026-12-14T12:00:00.000Z", "2026-12-16")).toBe(2);
    expect(loadingLate(2)).toBe(false);
    expect(daysSinceDo("2026-12-13T12:00:00.000Z", "2026-12-16")).toBe(3);
    expect(loadingLate(3)).toBe(true);
    expect(daysSinceDo(null, "2026-12-16")).toBeNull();
    expect(loadingLate(null)).toBe(false);
  });

  it("reads the loader and the trucks from the form", () => {
    const staff = [{ id: "u1", name: "Amina" }];
    expect(loadedByChoice({ loadedById: "u1" }, staff)).toEqual({ name: "Amina", userId: "u1" });
    expect(loadedByChoice({ loadedById: "u1", loadedByName: "Casual hand" }, staff)).toEqual({ name: "Casual hand", userId: null });
    expect(trucksFromFields({ truck_0: "KBA 123", container_0: "TEMU1", truck_1: "", container_1: "TEMU2", trucks: "extra" })).toBe("TEMU1 KBA 123; extra");
    expect(containerSummary(["TEMU1", "TEMU2"])).toBe("2 · TEMU1, TEMU2");
    expect(containerWeightLabel("PCIU9887670", 26800)).toBe("PCIU9887670(W-26.8t)");
    expect(containerWeightLabel("PCIU9887670", 26000)).toBe("PCIU9887670(W-26t)");
    expect(containerWeightLabel("PCIU9887670", 26840)).toBe("PCIU9887670(W-26.8t)");
    expect(containerWeightLabel("PCIU9887670", null)).toBe("PCIU9887670");
    expect(containerSummary([{ number: "PCIU9887670", weightKg: 26800 }, { number: "TEMU2", weightKg: null }])).toBe("2 · PCIU9887670(W-26.8t), TEMU2");
    expect(splitContainerWeightLabel("EITU9511936(W-19.2t)")).toEqual({ number: "EITU9511936", weight: "(W-19.2t)" });
    expect(splitContainerWeightLabel("EISU8533855")).toEqual({ number: "EISU8533855", weight: null });
    expect(containerSummaryParts("2 · EITU9511936(W-19.2t), EISU8533855")).toEqual({
      prefix: "2 · ",
      items: [{ number: "EITU9511936", weight: "(W-19.2t)" }, { number: "EISU8533855", weight: null }],
    });
    const lines = layoutContainerPieces(
      [
        { text: "3 · ", color: "#1b1f24" },
        { text: "EITU9511936", color: "#1b1f24" },
        { text: "(W-19.2t)", color: "#dc2626", bold: true },
      ],
      130,
      (text) => text.length * 6,
    );
    expect(lines.map((line) => line.map((piece) => piece.text).join(""))).toEqual(["3 · ", "EITU9511936(W-19.2t)"]);
    expect(lines[1].some((piece) => piece.text === "(W-19.2t)" && piece.color === "#dc2626")).toBe(true);
    expect(confirmLoadingIssues({ loadedOn: "2026-12-17", loadedBy: "Amina", today: "2026-12-16" })).toContain("Loading date cannot be in the future");
    expect(confirmLoadingIssues({ loadedOn: "2026-12-16", loadedBy: "  ", today: "2026-12-16" })).toContain("Who loaded is required");
    expect(confirmLoadingIssues({ loadedOn: "2026-12-16", loadedBy: "Amina", today: "2026-12-16" })).toEqual([]);
    expect(undoLoadingIssue("short")).toMatch(/8 characters/);
    expect(undoLoadingIssue("Wrong truck was recorded")).toBeNull();
    expect(followUpIssues({ chasedAt: "2026-12-16T18:00", chasedBy: "Amina", note: "Called the line", now: new Date("2026-12-16T16:00:00.000Z") })).toEqual([]);
    expect(followUpIssues({ chasedAt: "2026-12-16T20:00", chasedBy: "Amina", note: "Called the line", now: new Date("2026-12-16T12:00:00.000Z") })).toContain("Follow-up time cannot be in the future");
    expect(followUpIssues({ chasedAt: "", chasedBy: "", note: "no" })).toEqual(expect.arrayContaining(["Follow-up date and time are required", "Who chased is required", "A short note is required"]));
    let panel = { open: false, generation: 0 };
    panel = nextFieldPanel(panel, "toggle");
    expect(panel).toEqual({ open: true, generation: 0 });
    panel = nextFieldPanel(panel, "cancel");
    expect(panel).toEqual({ open: false, generation: 1 });
    panel = nextFieldPanel(panel, "toggle");
    panel = nextFieldPanel(panel, "toggle");
    expect(panel.open).toBe(false);
    expect(panel.generation).toBe(2);
    expect(displayBlNumber(",142654191886")).toBe("142654191886");
    expect(displayBlNumber("  147601987092, ")).toBe("147601987092");
    expect(fieldConsigneeName("  Northline  ")).toBe("Northline");
    expect(fieldConsigneeName("  ")).toBe("—");
    expect(fieldShippingLine("eve")).toBe("EVERGREEN");
    expect(fieldShippingLine("Evergreen")).toBe("EVERGREEN");
    expect(fieldShippingLine("")).toBe("—");
    expect(fieldShippingLine(null)).toBe("—");
  });

  it("fits every column on the page and uses larger type for a short list", () => {
    const wide = fieldPdfColumnWidths([1.25, 1.05, 1.35, 2.1, 1.05, 1.05, 1, 0.75, 1.7], FIELD_PDF_PAGE.width - FIELD_PDF_PAGE.margin * 2);
    const content = FIELD_PDF_PAGE.width - FIELD_PDF_PAGE.margin * 2;
    expect(wide).toHaveLength(9);
    expect(wide.reduce((sum, width) => sum + width, 0)).toBeCloseTo(content, 2);
    expect(Math.min(...wide)).toBeGreaterThan(40);
    expect(fieldPdfFontSize(3, 7)).toBeGreaterThan(fieldPdfFontSize(60, 9));
    expect(fieldPdfFontSize(80, 9)).toBe(7);
    const sections = awaitingPdfSections([
      { missing: "entry" as const, days: 1, bl: "new" },
      { missing: "do" as const, days: 6, bl: "old" },
      { missing: "do" as const, days: 2, bl: "mid" },
      { missing: "entry" as const, days: 9, bl: "late" },
    ]);
    expect(sections[0].title).toBe("ENTRY READY – NO D.O.");
    expect(sections[0].tone).toBe("amber");
    expect(sections[0].rows.map((row) => row.bl)).toEqual(["old", "mid"]);
    expect(sections[1].title).toBe("D.O. READY – NO ENTRY");
    expect(sections[1].rows.map((row) => row.bl)).toEqual(["late", "new"]);
    expect(fieldRowMatches({ blNumber: "BL1", client: "KAISH", consignee: "Northline", entryNumber: "", containerText: "", shippingLine: "", loadedByName: "", trucks: "", confirmedByName: "", notes: "", followUps: [] }, "north", "")).toBe(true);
    expect(fieldRowMatches({ blNumber: "BL1", client: "KAISH", consignee: "Northline", entryNumber: "", containerText: "", shippingLine: "", loadedByName: "", trucks: "", confirmedByName: "", notes: "", destination: "ELDORET", followUps: [] }, "eldoret", "")).toBe(true);
    expect(containerSelectionIssue(["TEMU1", "TEMU2"], ["TEMU9"])).toMatch(/already on this BL/);
    expect(containerSelectionIssue(["TEMU1"], [])).toMatch(/Tick at least one/);
    expect(containerSelectionIssue(["TEMU1"], ["TEMU1"])).toBeNull();
    expect(alreadyLoadedIssue(["TEMU1"], ["TEMU1"])).toMatch(/Already loaded/);
    expect(loadCovered(["TEMU1", "TEMU2"], [{ legacy: false, containers: ["TEMU1"] }])).toBe(false);
    expect(loadCovered(["TEMU1", "TEMU2"], [{ legacy: false, containers: ["TEMU1"] }, { legacy: false, containers: ["TEMU2"] }])).toBe(true);
    expect(loadCovered(["TEMU1"], [{ legacy: true, containers: [] }])).toBe(true);
    expect(unregisteredTruckIssue("KBA9", null, "", "0700")).toMatch(/owner/);
    expect(unregisteredTruckIssue("KBA9", null, "Ali", "")).toMatch(/at least 2 names/);
    expect(unregisteredTruckIssue("KBA9", null, "Ali Hauliers", "")).toBeNull();
    expect(unregisteredTruckIssue("KBA9", "truck-1", "", "")).toBeNull();
    const fleet = [{ id: "t1", plate: "KBA 123A" }];
    expect(truckChoiceIssue({ mode: "registered", plate: "KZZ999Z", truckId: "", owner: "" }, fleet)).toMatch(/not on the fleet/);
    expect(truckChoiceIssue({ mode: "registered", plate: "KBA123A", truckId: "t1", owner: "" }, fleet)).toBeNull();
    expect(truckChoiceIssue({ mode: "registered", plate: "KZZ999Z", truckId: "t1", owner: "Ali" }, fleet)).toMatch(/not on the fleet/);
    expect(truckChoiceIssue({ mode: "other", plate: "", truckId: "", owner: "Ali" }, fleet)).toMatch(/plate/);
    expect(truckChoiceIssue({ mode: "other", plate: "KZZ999Z", truckId: "", owner: "" }, fleet)).toMatch(/owner/);
    expect(truckChoiceIssue({ mode: "other", plate: "KBA 123A", truckId: "", owner: "Ali" }, fleet)).toMatch(/Registered truck/);
    expect(truckChoiceIssue({ mode: "other", plate: "KZZ999Z", truckId: "", owner: "Ali Hauliers" }, fleet)).toBeNull();
    expect(isOtherTruck({ source: "", truckId: "t1", ownerName: "" })).toBe(false);
    expect(isOtherTruck({ source: "", truckId: null, ownerName: "Ali Hauliers" })).toBe(true);
    expect(isOtherTruck({ source: "REGISTERED", truckId: null, ownerName: "" })).toBe(false);
    expect(truckRecordText({ plate: "KBA 123A", source: "REGISTERED", truckId: "t1", ownerName: "" })).toBe("KBA 123A");
    expect(truckRecordText({ plate: "KZZ999Z", source: "OTHER", truckId: null, ownerName: "Ali Hauliers" })).toBe("KZZ999Z · Other truck · Ali Hauliers");
    expect(otherTruckPlateIssue("KDT 071R")).toBeNull();
    expect(otherTruckPlateIssue("kdt071r")).toBeNull();
    expect(otherTruckPlateIssue("  Kdt  071 R ")).toBeNull();
    expect(normalizeOtherTruckPlate("kdt071r")).toBe("KDT 071R");
    expect(normalizeOtherTruckPlate("KDT 071R")).toBe("KDT 071R");
    expect(otherTruckPlateIssue("R071KDT")).toBeNull();
    expect(normalizeOtherTruckPlate("r071kdt")).toBe("R071KDT");
    expect(otherTruckPlateIssue("K7DT01R")).toBeNull();
    expect(normalizeOtherTruckPlate("k7dt01r")).toBe("K7DT01R");
    for (const plate of ["KDT71R", "KDT071RR", "KDTA71R", "KDT0712", "KDT-071", "KDT 071!"]) {
      expect(otherTruckPlateIssue(plate)).toMatch(/KDT 071R/);
    }
    expect(truckChoiceIssue({ mode: "other", plate: "kdt071r", truckId: "", owner: "Ali Hauliers" }, fleet)).toBeNull();
    expect(truckChoiceIssue({ mode: "other", plate: "KDTA71R", truckId: "", owner: "Ali" }, fleet)).toMatch(/KDT 071R/);
    expect(matchListedTruck("kba 1", [{ id: "t1", plate: "KBA1" }])).toBe("t1");
    expect(matchListedTruck("KXX1", [{ id: "t1", plate: "KBA1" }])).toBeNull();
    expect(fieldTripMismatch({ container: "TEMU1", plate: "KBA1", loadingDate: "2026-12-16" }, [])).toMatch(/No transport trip/);
    expect(fieldTripMismatch(
      { container: "TEMU1", plate: "KBA1", loadingDate: "2026-12-16" },
      [{ container: "TEMU1", plate: "KBA2", loadingDate: "2026-12-15" }],
    )).toBe("Field: truck KBA1, date 2026-12-16 vs Transport: truck KBA2, date 2026-12-15.");
    expect(fieldTripMismatch(
      { container: "TEMU1", plate: "KBA1", loadingDate: "2026-12-16" },
      [{ container: "TEMU1", plate: "KBA 1", loadingDate: "2026-12-16" }],
    )).toBeNull();
  });

  it("prints a plain landscape list without a letterhead", async () => {
    const pdf = await fieldLoadingPdf({
      title: "Awaiting D.O. or Entry",
      printedAt: "16 Dec 2026, 20:47 EAT",
      headers: ["BL", "Client", "Containers"],
      weights: [1, 1, 2],
      sections: [
        { title: "ENTRY READY – NO D.O.", tone: "amber", rows: [{ cells: ["BL1", "KAISH", "2 · PCIU9887670(W-26.8t), DMOU2"], late: true }] },
        { title: "D.O. READY – NO ENTRY", tone: "red", rows: [{ cells: ["BL2", "ORIENT", "1 · DMOU3"], late: false }] },
      ],
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    const page = doc.getPages()[0];
    const size = page.getSize();
    expect(size.width).toBeGreaterThan(size.height);
    expect(Math.round(size.width)).toBe(842);
  });
});

describe("field loading default tab", () => {
  it("opens Pending Loading when no tab is given, and keeps an explicit tab", () => {
    expect(fieldLoadingTab(undefined)).toBe("pending");
    expect(fieldLoadingTab("")).toBe("pending");
    expect(fieldLoadingTab("pending")).toBe("pending");
    expect(fieldLoadingTab("awaiting")).toBe("awaiting");
    expect(fieldLoadingTab("delivered")).toBe("delivered");
    expect(fieldLoadingTab("gateout")).toBe("gateout");
    expect(fieldLoadingTab("other")).toBe("pending");
  });
});

describe("field loading clearance yards", () => {
  it("uses the registered entry station, then the file station, then the CFS text", () => {
    expect(fieldClearancePlace({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO1", entryStation: "CNT", clearanceStation: "MCT" })).toEqual({ key: "port", label: "PORT / CNT" });
    expect(fieldClearancePlace({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO1", entryStation: "FOCUS", clearanceStation: "AUT" })).toEqual({ key: "foc", label: "FOC" });
    expect(fieldClearancePlace({ entryStatus: "REGISTERED", officeEntryNumber: "26NBO1", entryStation: "", clearanceStation: "MCT" })).toEqual({ key: "mct", label: "MCT" });
    expect(fieldClearancePlace({ entryStatus: "NOT_REGISTERED", officeEntryNumber: "", entryStation: "MCT", clearanceStation: "AUT" })).toEqual({ key: "aut", label: "AUT" });
    expect(fieldClearancePlace({ clearanceStation: "", cfsOrPort: "ICD" })).toEqual({ key: "icd", label: "ICD" });
    expect(fieldClearancePlace({ clearanceStation: "", cfsOrPort: "" })).toEqual({ key: "unassigned", label: "Unassigned" });
    for (const value of ["CNT", "PORT", "CNT/PORT", "PORT/CNT", "CNT/PORT CLEARANCE"]) {
      expect(fieldClearancePlace({ clearanceStation: value }).label).toBe("PORT / CNT");
    }
    expect(fieldClearancePlace({ clearanceStation: "FOC" }).label).toBe("FOC");
    expect(fieldClearancePlace({ clearanceStation: "OTHER", clearanceStationOther: "Kilindini" })).toEqual({ key: "other:KILINDINI", label: "Kilindini" });
  });

  it("counts yards inside the current filtered list and names the PDF", () => {
    const rows = [
      { locationKey: "port", location: "PORT / CNT", client: "KAISH" },
      { locationKey: "mct", location: "MCT", client: "KAISH" },
      { locationKey: "mct", location: "MCT", client: "SUMMER" },
      { locationKey: "other:LPC", location: "LPC", client: "KAISH" },
      { locationKey: "unassigned", location: "Unassigned", client: "KAISH" },
    ];
    const kaish = rows.filter((row) => row.client === "KAISH");
    const tabs = fieldYardTabs(kaish);
    expect(tabs.map((tab) => [tab.label, tab.count])).toEqual([
      ["All", 4],
      ["PORT / CNT", 1],
      ["MCT", 1],
      ["FOC", 0],
      ["AUT", 0],
      ["ICD", 0],
      ["LPC", 1],
      ["Unassigned", 1],
    ]);
    expect(kaish.filter((row) => fieldYardMatches(row, "mct"))).toHaveLength(1);
    expect(kaish.filter((row) => fieldYardMatches(row, "all"))).toHaveLength(4);
    expect(fieldPdfTitle("Pending Loading", "MCT")).toBe("Field Loading — Pending Loading · MCT");
    expect(fieldPdfTitle("Pending Loading", "PORT / CNT")).toBe("Field Loading — Pending Loading · PORT / CNT");
    expect(fieldPdfTitle("Delivered", "All")).toBe("Field Loading — Delivered");
  });
});

describe("field loading permissions", () => {
  it("lets every signed-in user look, Delivery Order access edit, and only an admin undo", () => {
    expect(canSeeFieldLoading(makePrincipal(["OTHER"]))).toBe(true);
    expect(canSeeFieldLoading(makePrincipal(["READ_ONLY"]))).toBe(true);
    expect(canSeeFieldLoading(null)).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["DELIVERY"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["OWNER"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canConfirmFieldLoading(makePrincipal(["FIELD"]))).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["TRANSPORT"]))).toBe(false);
    expect(canConfirmFieldLoading(makePrincipal(["ACCOUNTANT"]))).toBe(false);
    expect(canUndoFieldLoading(makePrincipal(["DELIVERY"]))).toBe(false);
    expect(canUndoFieldLoading(makePrincipal(["OWNER"]))).toBe(true);
    expect(canUndoFieldLoading(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
  });
});

describe("confirm and undo", () => {
  beforeEach(() => {
    vi.mocked(prisma.billOfLading.findUnique).mockReset();
    vi.mocked(prisma.user.findMany).mockReset();
    vi.mocked(prisma.truck.findMany).mockReset();
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t1", registration: "KBA1" }] as never);
    vi.mocked(prisma.fieldLoadingTruck.findMany).mockReset();
    vi.mocked(prisma.fieldLoadingTruck.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.fieldLoading.create).mockReset();
    vi.mocked(prisma.fieldLoading.deleteMany).mockReset();
    vi.mocked(prisma.fieldLoading.deleteMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.fieldLoading.findMany).mockReset();
    vi.mocked(prisma.fieldLoading.findUnique).mockReset();
    vi.mocked(prisma.fieldLoading.count).mockReset();
    vi.mocked(prisma.fieldLoading.update).mockReset();
    vi.mocked(prisma.fieldLoadingTruck.update).mockReset();
    vi.mocked(prisma.fieldGatePass.create).mockReset();
    vi.mocked(prisma.fieldGatePass.findFirst).mockReset();
    vi.mocked(prisma.fieldGatePass.findUnique).mockReset();
    vi.mocked(prisma.fieldGatePass.delete).mockReset();
    vi.mocked(prisma.fieldGatePass.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.fieldGatePass.create).mockResolvedValue({ id: "pass1", reference: "CGP-20261226-001" } as never);
    vi.mocked(prisma.fieldGatePass.delete).mockResolvedValue({} as never);
    vi.mocked(prisma.fieldGateTruckChange.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.officeAlert.updateMany).mockReset();
    vi.mocked(prisma.officeAlert.findFirst).mockReset();
    vi.mocked(prisma.officeAlert.create).mockReset();
    vi.mocked(prisma.fieldDoFollowUp.create).mockReset();
    vi.mocked(writeAudit).mockReset();
  });

  it("saves a loading plan and refuses a future date or a second plan", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue(ready as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "u1", name: "Amina" }] as never);
    vi.mocked(prisma.fieldLoading.create).mockResolvedValue({ id: "load1" } as never);
    vi.mocked(prisma.officeAlert.updateMany).mockResolvedValue({ count: 1 } as never);
    const actor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    await confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truck_0: "KBA1", truckId_0: "t1", container_0: "TEMU1" });
    expect(prisma.fieldLoading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ blId: "bl1", loadedByName: "Amina", loadedById: "u1", trucks: "TEMU1 KBA1", confirmedById: "do-1", gatePassId: "pass1", gateOutAt: null }),
    });
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "CREATE", blId: "bl1" }));
    expect(prisma.fieldLoading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lines: { create: [expect.objectContaining({ plate: "KBA1", truckId: "t1", source: "REGISTERED", ownerName: "" })] },
      }),
    });
    vi.mocked(prisma.container.findMany).mockResolvedValue([{ id: "c1", number: "TEMU1", ownFleetReservation: { reservedBy: { name: "Reene Wanjiku" } } }] as never);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ ownerName: "BULLE CKING" } as never);
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truck_0: "KBA1", truckId_0: "t1", container_0: "TEMU1" })).rejects.toThrow(/reserved for CK trucks by Reene Wanjiku/);
    vi.mocked(prisma.truck.findUnique).mockResolvedValue({ ownerName: "CARGOKING EXPRESS LTD" } as never);
    await confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truck_0: "KBA1", truckId_0: "t1", container_0: "TEMU1" });
    vi.mocked(prisma.container.findMany).mockResolvedValue([] as never);
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truckMode_0: "registered", truck_0: "KZZ999Z", container_0: "TEMU1" })).rejects.toThrow(/not on the fleet/);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truckMode_0: "other", truck_0: "KDTA71R", owner_0: "Ali Hauliers", container_0: "TEMU1" })).rejects.toThrow(/KDT 071R/);
    await confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1", load_0: "yes", truckMode_0: "other", truck_0: "kdt071r", owner_0: "Ali Hauliers", container_0: "TEMU1" });
    expect(prisma.fieldLoading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lines: { create: [expect.objectContaining({ plate: "KDT 071R", truckId: null, source: "OTHER", ownerName: "ALI HAULIERS" })] },
      }),
    });
    expect(prisma.officeAlert.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "NEW_TRUCK", message: expect.stringContaining("owner ALI HAULIERS") }),
    });
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2999-01-01", loadedById: "u1" })).rejects.toThrow(/future/);
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({ ...ready, fieldLoadings: [{ lines: [{ containerNumber: "TEMU1" }] }] } as never);
    await expect(confirmFieldLoading(actor, { blId: "bl1", loadedOn: "2020-01-02", loadedById: "u1" })).rejects.toThrow(/already on a loading plan/);
    await expect(confirmFieldLoading(makePrincipal(["TRANSPORT"]), { blId: "bl1", loadedOn: "2020-01-02", loadedByName: "Amina" })).rejects.toThrow(/Delivery Order/);
  });

  it("lets an admin undo with a reason and writes that reason to the audit", async () => {
    vi.mocked(prisma.fieldLoading.findMany).mockResolvedValue([{
      id: "load1",
      blId: "bl1",
      loadedOn: new Date("2026-12-16T12:00:00.000Z"),
      loadedByName: "Amina",
      trucks: "TEMU1 KBA1",
      notes: "",
      confirmedAt: new Date("2026-12-16T10:00:00.000Z"),
      confirmedBy: { name: "Field Person" },
      bl: { id: "bl1", blNumber: "BL100" },
    }] as never);
    vi.mocked(prisma.fieldLoading.deleteMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.officeAlert.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    await expect(undoFieldLoading(makePrincipal(["TRANSPORT"], { id: "t1" }), { blId: "bl1", reason: "Wrong truck was recorded" })).rejects.toThrow(/Admin or Super Admin/);
    expect(prisma.fieldLoading.deleteMany).not.toHaveBeenCalled();
    await undoFieldLoading(makePrincipal(["OWNER"], { id: "admin-1" }), { blId: "bl1", reason: "Wrong truck was recorded" });
    expect(prisma.fieldLoading.deleteMany).toHaveBeenCalledWith({ where: { blId: "bl1" } });
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "DELETE",
      summary: expect.stringContaining("Wrong truck was recorded"),
    }));
    await expect(undoFieldLoading(makePrincipal(["SUPER_ADMIN"], { id: "sa" }), { blId: "bl1", reason: "short" })).rejects.toThrow(/8 characters/);
  });

  it("logs a follow-up only while the D.O. is still not issued", async () => {
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({
      id: "bl1",
      blNumber: "BL100",
      entryStatus: "REGISTERED",
      officeEntryNumber: "26NBO100",
      doRecord: { issued: false },
    } as never);
    vi.mocked(prisma.fieldDoFollowUp.create).mockResolvedValue({ id: "fu1" } as never);
    const actor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    await logDoFollowUp(actor, { blId: "bl1", chasedAt: "2020-01-02T09:30", chasedByName: "DO Person", note: "Asked shipping for the D.O." });
    expect(prisma.fieldDoFollowUp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ blId: "bl1", chasedByName: "DO Person", chasedById: "do-1", note: "Asked shipping for the D.O.", recordedById: "do-1" }),
    });
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({
      id: "bl1",
      blNumber: "BL100",
      entryStatus: "REGISTERED",
      officeEntryNumber: "26NBO100",
      dischargeDate: new Date("2026-12-01T12:00:00.000Z"),
      doRecord: { issued: true },
    } as never);
    await expect(logDoFollowUp(actor, { blId: "bl1", chasedAt: "2020-01-02T09:30", note: "Too late now" })).rejects.toThrow(/not waiting/);
    await expect(logDoFollowUp(makePrincipal(["TRANSPORT"]), { blId: "bl1", chasedAt: "2020-01-02T09:30", note: "Hello there" })).rejects.toThrow(/Delivery Order/);
  });
});

describe("delivery gate pass", () => {
  it("keeps planned containers off Delivered until Gate Out", () => {
    const planned = fieldLoadPack({ gateOutAt: null, lines: [{ containerNumber: "TEMU1", gateOutAt: null }, { containerNumber: "TEMU2", gateOutAt: null }] });
    const partial = fieldLoadPack({ gateOutAt: null, lines: [{ containerNumber: "TEMU1", gateOutAt: new Date() }, { containerNumber: "TEMU2", gateOutAt: null }] });
    const done = fieldLoadPack({ gateOutAt: new Date(), lines: [{ containerNumber: "TEMU1", gateOutAt: new Date() }, { containerNumber: "TEMU2", gateOutAt: new Date() }] });
    expect(plannedCovered(["TEMU1", "TEMU2"], [planned])).toBe(true);
    expect(deliveredCovered(["TEMU1", "TEMU2"], [planned])).toBe(false);
    expect(openContainerNumbers(["TEMU1", "TEMU2"], [planned])).toEqual([]);
    expect(deliveredCovered(["TEMU1", "TEMU2"], [partial])).toBe(false);
    expect(deliveredCovered(["TEMU1", "TEMU2"], [done])).toBe(true);
    expect(deliveredCovered([], [fieldLoadPack({ gateOutAt: null, lines: [{ containerNumber: "", gateOutAt: null }] })])).toBe(false);
    expect(deliveredCovered([], [fieldLoadPack({ gateOutAt: new Date(), lines: [] })])).toBe(true);
    expect(gatePassReference("2026-12-26", 1)).toBe("CGP-20261226-001");
    expect(gatePassFileName("CGP-20261226-001")).toBe("CARGOKING DELIVERY GATE PASS CGP-20261226-001.pdf");
    expect(gatePassLocationLabel({ key: "foc", label: "FOC" })).toBe("FOCUS CFS");
    expect(blLastDigits("280409351")).toBe("351");
    expect(blLastDigits("142654190051")).toBe("051");
    expect(blLastDigits("BL-12")).toBe("12");
    expect(blLastDigits("FOCUS-CFS")).toBe("");
    expect(gatePassConsigneeLabel("Rongtai", "280409351")).toBe("Rongtai 351");
    expect(gatePassConsigneeLabel("  ", "142654190051")).toBe("— 051");
    expect(gatePassConsigneeLabel("Northline", "SHORT")).toBe("Northline");
    expect(fieldConsigneeName("Rongtai")).toBe("Rongtai");
    expect(driverPhoneDisplay("")).toBe("—");
    expect(driverPhoneDisplay("0712345678")).toBe("0712345678");
    expect(driverTelHref("0712 345 678")).toBe("tel:0712345678");
    expect(driverTelHref("—")).toBeNull();
    expect(fieldDriverPhone("0712999000", "0712000101")).toBe("0712999000");
    expect(fieldDriverPhone("", "0712000101")).toBe("0712000101");
    expect(canEditFieldLoading(makePrincipal(["DELIVERY"]))).toBe(false);
    expect(canEditFieldLoading(makePrincipal(["OWNER"]))).toBe(true);
    expect(canEditFieldLoading(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
  });

  it("prints a portrait CARGOKING DELIVERY GATE PASS that opens as a PDF", async () => {
    const pdf = await gatePassPdf({
      reference: "CGP-20261226-001",
      location: "FOCUS CFS",
      preparedAt: new Date("2026-12-26T19:48:00.000Z"),
      preparedBy: "Screen Admin",
      notes: "Load in the order listed. Ground team to sign after loading.",
      lines: [
        { blNumber: "280409351", entryNumber: "26NBO1", container: "MRKU2462735", weightKg: 24500, consignee: "RONGTAI 351", destination: "NAIROBI", truck: "KDA 101A", driverPhone: "0712000351", notes: "" },
        { blNumber: "280409351", container: "MRKU6910423", weightKg: 25100, consignee: "RONGTAI 351", destination: "NAIROBI", truck: "KDA 102B", notes: "" },
        { blNumber: "280409862", container: "TGHU1602906", weightKg: 26800, consignee: "MILKY 862", destination: "ELDORET", truck: "KDB 201C", notes: "" },
        { blNumber: "280409862", container: "SUDU7434184", weightKg: 27250, consignee: "MILKY 862", destination: "ELDORET", truck: "KDB 202D", notes: "" },
        { blNumber: "280409047", container: "OOLU0531940", weightKg: 23900, consignee: "FULLZE 047", destination: "NAKURU", truck: "KDC 301E", notes: "" },
        { blNumber: "280409047", container: "CSLU1842639", weightKg: 22100, consignee: "FULLZE 047", destination: "NAKURU", truck: "KDC 302F", notes: "" },
        { blNumber: "280409193", container: "TEMU8013389", weightKg: 19800, consignee: "NORTHLINE 193", destination: "MOMBASA", truck: "KDD 401G", notes: "" },
        { blNumber: "280409193", container: "MSKU7327238", weightKg: 30500, consignee: "NORTHLINE 193", destination: "MOMBASA", truck: "KDD 402H", notes: "" },
      ],
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const size = doc.getPages()[0].getSize();
    expect(size.height).toBeGreaterThan(size.width);
    expect(GATE_PASS_TITLE).toBe("CARGOKING DELIVERY GATE PASS");
    const { execFileSync } = await import("child_process");
    const { mkdtempSync, writeFileSync } = await import("fs");
    const { tmpdir } = await import("os");
    const { join } = await import("path");
    const file = join(mkdtempSync(join(tmpdir(), "gate-pass-")), "pass.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(text).toContain("280409351");
    expect(text).toContain("RONGTAI 351");
    expect(text).toContain("0712000351");
    expect(text).toContain("Driver Number");
    expect(text).toContain("Entry Number");
    expect(text).toContain("26NBO1");
    expect(text).toContain("FULLZE 047");
    expect(text).toContain("24,500 kg");
    expect(text).toContain("30,500 kg");
    const longPdf = await gatePassPdf({
      reference: "CGP-20261226-003",
      location: "FOCUS CFS",
      preparedAt: new Date("2026-12-26T19:48:00.000Z"),
      preparedBy: "Screen Admin",
      notes: "",
      lines: [
        { blNumber: "280409351", container: "", consignee: "RONGTAI INTERNATIONAL COMMODITIES LIMITED 351", destination: "NAIROBI", truck: "KDA 101A", notes: "" },
      ],
    });
    const longFile = join(mkdtempSync(join(tmpdir(), "gate-pass-long-")), "pass.pdf");
    writeFileSync(longFile, longPdf);
    const longText = execFileSync("pdftotext", ["-layout", longFile, "-"], { encoding: "utf8" });
    expect(longText).toContain("351");
    expect(longText).toContain("Loose cargo");
    expect(longText).toContain("280409351");
    const long = await gatePassPdf({
      reference: "CGP-20261226-002",
      location: "FOCUS CFS",
      preparedAt: new Date("2026-12-26T19:48:00.000Z"),
      preparedBy: "Screen Admin",
      notes: "",
      lines: Array.from({ length: 40 }, (_, index) => ({
        blNumber: `BL${index + 1}`,
        container: `CONT${index + 1}`,
        consignee: "DEMO",
        destination: "NAIROBI",
        truck: "KDA 101A",
        notes: "",
      })),
    });
    const longDoc = await PDFDocument.load(long);
    expect(longDoc.getPageCount()).toBeGreaterThan(1);
  });

  it("confirms Gate Out for one container or the whole slip, and refuses view-only users", async () => {
    const actor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    const waitingPass = {
      id: "pass1",
      reference: "CGP-20261226-001",
      loadings: [{
        id: "load1",
        gateOutAt: null,
        lines: [
          { id: "line1", containerNumber: "TEMU1", gateOutAt: null },
          { id: "line2", containerNumber: "TEMU2", gateOutAt: null },
        ],
        bl: { id: "bl1", blNumber: "BL100", containers: [{ number: "TEMU1" }, { number: "TEMU2" }], fieldLoadings: [] },
      }],
    };
    vi.mocked(prisma.fieldGatePass.findUnique)
      .mockResolvedValueOnce(waitingPass as never)
      .mockResolvedValueOnce({
        id: "pass1",
        loadings: [{ gateOutAt: null, lines: [{ gateOutAt: new Date() }, { gateOutAt: null }] }],
      } as never);
    vi.mocked(prisma.fieldGateTruckChange.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.fieldLoadingTruck.update).mockReset();
    vi.mocked(prisma.fieldLoadingTruck.update).mockResolvedValue({} as never);
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue({
      id: "load1",
      gateOutAt: null,
      lines: [
        { id: "line1", containerNumber: "TEMU1", gateOutAt: new Date() },
        { id: "line2", containerNumber: "TEMU2", gateOutAt: null },
      ],
      bl: { id: "bl1", blNumber: "BL100", containers: [{ number: "TEMU1" }, { number: "TEMU2" }], fieldLoadings: [{ id: "load1", gateOutAt: null, lines: [{ containerNumber: "TEMU1", gateOutAt: new Date() }, { containerNumber: "TEMU2", gateOutAt: null }] }] },
    } as never);
    vi.mocked(prisma.fieldLoading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.officeAlert.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(writeAudit).mockResolvedValue(undefined as never);
    await expect(confirmGateOut(makePrincipal(["TRANSPORT"]), { gatePassId: "pass1" })).rejects.toThrow(/Delivery Order/);
    const one = await confirmGateOut(actor, { gatePassId: "pass1", lineId: "line1" });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({ where: { id: "line1" }, data: expect.objectContaining({ gateOutById: "do-1" }) });
    expect(one.delivered).toBe(false);
  });

  it("keeps the original truck until Admin approves a change, and notifies through an office alert", async () => {
    const editor = makePrincipal(["DELIVERY"], { id: "do-1", name: "DO Person" });
    vi.mocked(prisma.fieldLoadingTruck.update).mockReset();
    vi.mocked(prisma.fieldGatePass.findUnique).mockResolvedValue({
      id: "pass1",
      reference: "CGP-20261227-001",
      loadings: [{
        id: "load1",
        blId: "bl1",
        gateOutAt: null,
        trucks: "TEMU1 KDA 101A",
        lines: [{ id: "line1", containerNumber: "TEMU1", plate: "KDA 101A", truckId: "t1", gateOutAt: null }],
        bl: { blNumber: "280409351" },
      }],
    } as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t2", registration: "KDA 202B" }] as never);
    vi.mocked(prisma.fieldGateTruckChange.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.fieldGateTruckChange.create).mockResolvedValue({ id: "chg1", reason: "Wrong truck" } as never);
    vi.mocked(prisma.officeAlert.create).mockResolvedValue({} as never);
    vi.mocked(writeAudit).mockResolvedValue(undefined as never);
    await requestGateTruckChange(editor, { gatePassId: "pass1", lineId: "line1", truckMode_0: "registered", truck_0: "KDA 202B", truckId_0: "t2", reason: "Wrong truck" });
    expect(prisma.fieldLoadingTruck.update).not.toHaveBeenCalled();
    expect(prisma.officeAlert.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "TRUCK_CHANGE", module: "FIELD", message: expect.stringContaining("waiting for Admin") }),
    });
    await expect(decideGateTruckChange(editor, { requestId: "chg1", decision: "APPROVE" })).rejects.toThrow(/Admin or Super Admin/);
    vi.mocked(prisma.fieldGateTruckChange.findUnique).mockResolvedValue({
      id: "chg1",
      status: "PENDING",
      lineId: "line1",
      loadingId: "load1",
      currentPlate: "KDA 101A",
      requestedPlate: "KDA 202B",
      requestedTruckId: "t2",
      requestedOwnerName: "",
      requestedOwnerPhone: "",
      requestedSource: "REGISTERED",
      line: { id: "line1" },
      requestedBy: { name: "DO Person" },
    } as never);
    vi.mocked(prisma.fieldGateTruckChange.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue({ id: "load1", trucks: "TEMU1 KDA 101A", lines: [{ containerNumber: "TEMU1", plate: "KDA 202B" }] } as never);
    vi.mocked(prisma.fieldLoading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.officeAlert.updateMany).mockResolvedValue({ count: 1 } as never);
    await decideGateTruckChange(makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" }), { requestId: "chg1", decision: "APPROVE" });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({
      where: { id: "line1" },
      data: expect.objectContaining({ plate: "KDA 202B", truckId: "t2" }),
    });
  });

  it("lets Admin add a driver number without changing Gate Out, and refuses other users", async () => {
    const loading = {
      id: "load1",
      loadedOn: new Date("2026-12-26T12:00:00.000Z"),
      loadedByName: "Hassan Ali",
      notes: "Load carefully",
      transportCompany: "",
      trucks: "TEMU1 KDA 101A",
      gateOutAt: null,
      gatePassId: "pass1",
      bl: { id: "bl1", blNumber: "280409351" },
      gatePass: { id: "pass1", notes: "Load carefully", reference: "CGP-20261227-001" },
      lines: [{ id: "line1", containerNumber: "TEMU1", plate: "KDA 101A", truckId: "t1", ownerName: "", ownerPhone: "", source: "REGISTERED", gateOutAt: null, truck: { id: "t1", ownerName: null, ownerPhone: null, driverId: null, driver: null } }],
    };
    vi.mocked(prisma.fieldLoading.findUnique).mockResolvedValue(loading as never);
    vi.mocked(prisma.fieldGateTruckChange.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.truck.findMany).mockResolvedValue([{ id: "t1", registration: "KDA 101A" }] as never);
    vi.mocked(prisma.fieldLoadingTruck.update).mockResolvedValue({} as never);
    vi.mocked(prisma.fieldLoading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.fieldGatePass.update).mockResolvedValue({} as never);
    vi.mocked(writeAudit).mockResolvedValue(undefined as never);
    await expect(editFieldLoading(makePrincipal(["DELIVERY"], { id: "do-1" }), { loadingId: "load1", lineId: "line1", loadedOn: "2026-12-26", loadedByName: "Hassan Ali", phone_0: "0712555000" })).rejects.toThrow(/Admin or Super Admin/);
    await editFieldLoading(makePrincipal(["OWNER"], { id: "admin-1", name: "Admin" }), {
      loadingId: "load1",
      lineId: "line1",
      loadedOn: "2026-12-26",
      loadedByName: "Hassan Ali",
      notes: "Load carefully",
      transportCompany: "",
      passNotes: "Load carefully",
      truckMode_0: "registered",
      truck_0: "KDA 101A",
      truckId_0: "t1",
      owner_0: "CargoKing",
      phone_0: "0712555000",
    });
    expect(prisma.fieldLoadingTruck.update).toHaveBeenCalledWith({
      where: { id: "line1" },
      data: expect.objectContaining({ ownerPhone: "0712555000", plate: "KDA 101A" }),
    });
    expect(prisma.fieldLoadingTruck.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ gateOutAt: expect.anything() }) }));
    expect(writeAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "UPDATE",
      entity: "FieldLoading",
      before: expect.objectContaining({ ownerPhone: "", plate: "KDA 101A" }),
      after: expect.anything(),
    }));
  });
});
