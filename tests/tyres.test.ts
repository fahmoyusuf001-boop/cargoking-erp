import { describe, expect, it } from "vitest";
import { driverMatchesQuery, driverQueryReady } from "../src/lib/drivers";
import { inspectionListMatchesQuery } from "../src/lib/truck-inspection";
import {
  normalizeTyreSerial,
  spareNeedsTyreSerial,
  tyreInspectionMismatch,
  tyreFitAnswerIssue,
  tyreIssueDraftIssue,
  tyreMismatchAlert,
  tyreSerialConflictMessage,
} from "../src/lib/tyres";

describe("tyre serials and driver search", () => {
  it("normalizes serials and requires them only for tyres", () => {
    expect(normalizeTyreSerial("  ab 123 ")).toBe("AB123");
    expect(spareNeedsTyreSerial({ code: "TYR-0001", partType: "Tyre", name: "Tyre" })).toBe(true);
    expect(spareNeedsTyreSerial({ code: "TYR-0002", partType: "Tube", name: "Tube" })).toBe(false);
    expect(spareNeedsTyreSerial({ code: "FLT-0012", partType: "Oil filter" })).toBe(false);
    expect(tyreIssueDraftIssue([{ serial: "12345", position: "drive-1-outer-left", condition: "NEW" }])).toBeNull();
    expect(tyreIssueDraftIssue([{ serial: "", position: "spare", condition: "NEW" }])).toContain("serial");
    expect(tyreIssueDraftIssue([
      { serial: "12345", position: "steer-left", condition: "NEW" },
      { serial: "12345", position: "steer-right", condition: "NEW" },
    ])).toContain("twice");
    expect(tyreFitAnswerIssue("", 2)).toContain("YES or NO");
    expect(tyreFitAnswerIssue("NO", 0)).toBeNull();
    expect(tyreFitAnswerIssue("YES", 2)).toBeNull();
    expect(tyreFitAnswerIssue("YES", 0)).toContain("1 to 22");
  });

  it("flags a serial already on another truck and a retread mismatch", () => {
    expect(tyreSerialConflictMessage("12345", "KDA200B")).toContain("already fitted on KDA200B");
    expect(tyreMismatchAlert({
      plate: "KDE 873R",
      position: "drive-1-outer-left",
      fittedCondition: "NEW",
      fittedSerial: "12345",
      foundSerial: "67890",
      foundCondition: "RE-TREAD",
    })).toBe("KDE 873R: drive 1 L outer tyre serial mismatch, fitted NEW 12345, found 67890 RE-TREAD");
    expect(tyreInspectionMismatch({
      expectedSerial: "12345",
      expectedCondition: "NEW",
      serialMatches: false,
      serialSeen: "67890",
      conditionSeen: "RE-TREAD",
    })).toBe(true);
    expect(tyreInspectionMismatch({
      expectedSerial: "12345",
      expectedCondition: "NEW",
      serialMatches: true,
      serialSeen: "12345",
      conditionSeen: "NEW",
    })).toBe(false);
  });

  it("matches drivers and inspection list search", () => {
    expect(driverQueryReady("j")).toBe(false);
    expect(driverMatchesQuery({ name: "DEMO Job Driver", phone: "0711000001" }, "job")).toBe(true);
    expect(driverMatchesQuery({ name: "DEMO Job Driver", phone: "0711000001" }, "0711")).toBe(true);
    expect(inspectionListMatchesQuery({
      driverName: "Ali",
      inspectedByName: "Clerk",
      items: [{ label: "Steer left tyre", note: "cut", status: "DAMAGED" }],
    }, "steer")).toBe(true);
    expect(inspectionListMatchesQuery({
      driverName: "Ali",
      inspectedByName: "Clerk",
      items: [{ label: "Steer left tyre", note: "cut", status: "GOOD" }],
    }, "steer")).toBe(false);
  });
});
