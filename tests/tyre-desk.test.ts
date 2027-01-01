import { describe, expect, it } from "vitest";
import { canUseTyresTab, makePrincipal, officeLinks } from "../src/lib/permissions";
import { tyreCheckMismatch, tyreFitIssue, tyreOdometerBackwards, tyreReceiveSerialIssue, tyreRemoveReason } from "../src/lib/tyre-desk";
import { TRUCK_INSPECTION_ITEMS } from "../src/lib/truck-inspection";
import { readFileSync } from "fs";

describe("tyres tab", () => {
  it("is only for job card clerks, the Spares manager, and admins", () => {
    expect(canUseTyresTab(makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true }))).toBe(true);
    expect(canUseTyresTab(makePrincipal(["OTHER"], { sparesManager: true }))).toBe(true);
    expect(canUseTyresTab(makePrincipal(["OWNER"]))).toBe(true);
    expect(canUseTyresTab(makePrincipal(["SPARES_CLERK"]))).toBe(false);
    expect(canUseTyresTab(makePrincipal(["TRANSPORT"]))).toBe(false);
    expect(officeLinks(makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true })).map((link) => link.href)).toContain("/tyres");
    expect(officeLinks(makePrincipal(["SPARES_CLERK"])).map((link) => link.href)).not.toContain("/tyres");
  });

  it("requires a serial per received tyre and blocks a backwards odometer", () => {
    expect(tyreReceiveSerialIssue(2, ["AB1"])).toContain("No serial, no stock");
    expect(tyreReceiveSerialIssue(2, ["ab 1", "AB2"])).toBeNull();
    expect(tyreOdometerBackwards(90, 100)).toContain("backwards");
    expect(tyreFitIssue({ serial: "AB1", position: "spare", status: "FITTED", positionTaken: false })).toContain("not in store");
    expect(tyreRemoveReason("missing")?.status).toBe("MISSING");
    expect(tyreCheckMismatch({ expectedSerial: "AB1", expectedKind: "NEW", foundSerial: "ZZ9", serialMatches: false })).toBe(true);
    expect(tyreCheckMismatch({ expectedSerial: "AB1", expectedKind: "NEW", foundSerial: "AB1", serialMatches: true, foundKind: "RE-TREAD" })).toBe(true);
  });

  it("keeps one inspection line for tyres and drops the job card tyre question", () => {
    expect(TRUCK_INSPECTION_ITEMS.some((item) => item.label === "Tyres: checked in the Tyres tab")).toBe(true);
    expect(TRUCK_INSPECTION_ITEMS.some((item) => item.label.includes("Steer left tyre"))).toBe(false);
    expect(readFileSync("src/components/spare-job-part-request.tsx", "utf8")).not.toContain("New tyres fitted?");
    expect(readFileSync("src/components/truck-inspection-form.tsx", "utf8")).not.toContain("New tyres fitted?");
    expect(readFileSync("src/components/spare-issue-form.tsx", "utf8")).not.toContain("SpareTyreFields");
  });
});
