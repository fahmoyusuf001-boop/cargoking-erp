import { describe, expect, it } from "vitest";
import { canSeeTruckInspection, makePrincipal } from "../src/lib/permissions";
import {
  INSPECTION_REPORT_MIN,
  TRUCK_INSPECTION_ITEMS,
  inspectionDamageMessage,
  inspectionOdometerIssue,
  inspectionReportIssue,
} from "../src/lib/truck-inspection";
import { spareJobCurrentStep } from "../src/lib/spares-jobs";

describe("truck inspection", () => {
  it("keeps the checklist, damage wording, and odometer rule", () => {
    expect(TRUCK_INSPECTION_ITEMS.some((item) => item.key === "tyres-tab" && item.label === "Tyres: checked in the Tyres tab")).toBe(true);
    expect(TRUCK_INSPECTION_ITEMS.some((item) => item.key === "tyre-spare")).toBe(false);
    expect(TRUCK_INSPECTION_ITEMS.some((item) => item.key === "wheel-nuts")).toBe(true);
    expect(inspectionDamageMessage("KDE 873R", "Trailer left rear tyre")).toBe("KDE 873R: Trailer left rear tyre DAMAGED");
    expect(inspectionOdometerIssue(100, 120)).toContain("at least");
    expect(inspectionReportIssue("too short")).toContain(String(INSPECTION_REPORT_MIN));
    expect(inspectionReportIssue("Brakes and tyres checked, truck fit to leave.")).toBeNull();
  });

  it("lets admins, spares managers, job card clerks, and transport staff open inspections", () => {
    expect(canSeeTruckInspection(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeeTruckInspection(makePrincipal(["OTHER"], { sparesManager: true }))).toBe(true);
    expect(canSeeTruckInspection(makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true }))).toBe(true);
    expect(canSeeTruckInspection(makePrincipal(["TRANSPORT"]))).toBe(true);
    expect(canSeeTruckInspection(makePrincipal(["OTHER"]))).toBe(false);
  });

  it("keeps a job card open until the close inspection report is written", () => {
    const ready = {
      status: "OPEN",
      findings: "Pads worn",
      workDone: "Replaced pads",
      noPartsNeeded: true,
      partsDone: true,
      timeOut: new Date("2027-01-01T10:00:00.000Z"),
      signatures: [
        { role: "DRIVER_HANDOVER" },
        { role: "MECHANIC" },
        { role: "SUPERVISOR" },
        { role: "SPARES_MANAGER" },
        { role: "DRIVER_COLLECTION" },
      ],
      lines: [],
    };
    expect(spareJobCurrentStep({ ...ready, inspectionReport: "" })).toBe(4);
    expect(spareJobCurrentStep({ ...ready, inspectionReport: "Truck checked and released to the driver." })).toBe(4);
  });
});
