import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  SPARE_JOB_INSPECTION_GUIDE,
  spareJobEngineHoursIssue,
  spareJobFinishIssue,
  spareJobInspectionIssue,
  spareJobServiceRaisedLabel,
  spareServiceDateIssue,
  spareServiceFormIssue,
  spareServiceSince,
} from "../src/lib/spares-jobs";

describe("job card finish service", () => {
  it("requires a real inspection report and a service decision", () => {
    expect(SPARE_JOB_INSPECTION_GUIDE).toBe("Please highlight the condition of the vehicle and what is to be checked on next visit.");
    expect(spareJobInspectionIssue("   ")).toContain("20 characters");
    expect(spareJobInspectionIssue("too short")).toContain("20 characters");
    expect(spareJobInspectionIssue("Brakes are good. Check pads next visit.")).toBeNull();
    expect(spareJobFinishIssue({
      report: "Brakes are good. Check pads next visit.",
      serviceDue: null,
      confirmedBy: "",
      serviceJobCardId: null,
      odometerKm: null,
      lastKm: 1000,
    })).toContain("service is due");
  });

  it("blocks YES until readings and the Oil Change card exist, and blocks a backwards odometer", () => {
    const report = "Brakes are good. Check pads next visit.";
    expect(spareJobFinishIssue({
      report,
      serviceDue: true,
      confirmedBy: "",
      serviceJobCardId: null,
      odometerKm: 900,
      lastKm: 1000,
    })).toContain("at least");
    expect(spareJobFinishIssue({
      report,
      serviceDue: true,
      confirmedBy: "",
      serviceJobCardId: null,
      odometerKm: 1200,
      lastKm: 1000,
      lastServiceDate: "2026-12-01",
      today: "2027-01-02",
    })).toContain("Oil Change");
    expect(spareJobFinishIssue({
      report,
      serviceDue: true,
      confirmedBy: "",
      serviceJobCardId: "oil-1",
      odometerKm: 1200,
      lastKm: 1000,
      lastServiceDate: "2026-12-01",
      today: "2027-01-02",
    })).toBeNull();
    expect(spareJobEngineHoursIssue(10, 40)).toContain("at least");
    expect(spareJobEngineHoursIssue(null, 40)).toBeNull();
    expect(spareJobServiceRaisedLabel("JC-2027-0012")).toBe("Service raised: JC-2027-0012");
    expect(spareServiceDateIssue("2027-01-03", "2027-01-02")).toContain("future");
    expect(spareServiceFormIssue({
      lastServiceDate: "",
      lastServiceKm: null,
      currentKm: 1200,
      lastRecordedKm: 1000,
      today: "2027-01-02",
    })).toContain("last service");
    expect(spareServiceFormIssue({
      lastServiceDate: "2026-12-01",
      lastServiceKm: null,
      currentKm: 1200,
      lastRecordedKm: 1000,
      today: "2027-01-02",
    })).toBeNull();
    expect(spareServiceFormIssue({
      lastServiceDate: "2026-12-01",
      lastServiceKm: 1100,
      currentKm: 1200,
      lastRecordedKm: 1000,
      today: "2027-01-02",
    })).toBeNull();
    expect(spareServiceSince({ currentKm: 1200, lastServiceKm: 1100, lastServiceDate: "2026-12-01", today: "2027-01-02" })).toEqual({ km: 100, days: 32 });
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("When was the last service done?");
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("disabled={!canOpen}");
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("photoReady");
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("image/jpeg");
    expect(readFileSync("src/server/spares-jobs.ts", "utf8")).toContain("Add a dashboard photo showing the mileage");
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("Odometer at service (km)");
    expect(readFileSync("src/server/spares-jobs.ts", "utf8")).toContain("jobType === \"SERVICE\"");
  });

  it("requires Confirmed by on the NO path", () => {
    const report = "Brakes are good. Check pads next visit.";
    expect(spareJobFinishIssue({
      report,
      serviceDue: false,
      confirmedBy: "  ",
      serviceJobCardId: null,
      odometerKm: null,
      lastKm: null,
      lastServiceDate: "2026-12-01",
      today: "2027-01-02",
    })).toContain("confirmed");
    expect(spareJobFinishIssue({
      report,
      serviceDue: false,
      confirmedBy: "Ali",
      serviceJobCardId: null,
      odometerKm: null,
      lastKm: null,
      lastServiceDate: "2026-12-01",
      today: "2027-01-02",
    })).toBeNull();
    expect(spareJobFinishIssue({
      report,
      serviceDue: false,
      confirmedBy: "Ali",
      serviceJobCardId: null,
      odometerKm: null,
      lastKm: null,
      today: "2027-01-02",
    })).toContain("last service");
  });

  it("keeps the finish form, guide, and double-submit guard on the job card", async () => {
    const page = readFileSync("src/app/(app)/spares/jobs/[id]/page.tsx", "utf8");
    const form = readFileSync("src/components/spare-job-finish-form.tsx", "utf8");
    const route = readFileSync("src/app/api/spares/jobs/route.ts", "utf8");
    expect(page).toContain("SpareJobFinishForm");
    expect(form).toContain("SPARE_JOB_INSPECTION_GUIDE");
    expect(form).toContain("Is service due?");
    expect(form).toContain("Open Oil Change job card");
    expect(form).toContain("Confirmed by");
    expect(form).toContain("SubmitButton");
    expect(route).toContain("guardFormPost");
    expect(route).toContain("open-oil-change");
    expect(readFileSync("src/server/spares-jobs.ts", "utf8")).toContain("findOpenOilChangeCard");
    expect(readFileSync("prisma/migrations/20270102060000_job_finish_service/migration.sql", "utf8")).toContain("serviceJobCardId");
    expect(readFileSync("src/app/(app)/spares/jobs/page.tsx", "utf8")).toContain("Service pending");
    expect(readFileSync("src/components/spare-truck-search.tsx", "utf8")).toContain("Service pending");
    expect(readFileSync("src/server/spares-jobs.ts", "utf8")).toContain("SERVICE_OVERDUE");
    expect(readFileSync("src/components/spare-job-finish-form.tsx", "utf8")).toContain("Mileage reading at that service (km)");
    expect(readFileSync("src/lib/spares-jobs.ts", "utf8")).toContain("SPARE_REQUIRE_LAST_SERVICE_MILEAGE");
    const { spareLastServiceLine, spareRequireLastServiceMileage } = await import("../src/lib/spares-jobs");
    expect(spareRequireLastServiceMileage(false, "")).toBe(false);
    expect(spareRequireLastServiceMileage(false, "1")).toBe(true);
    expect(spareLastServiceLine({ date: "2026-12-01", daysAgo: 32, km: null })).toBe("Last service: 2026-12-01 (32 days ago)");
    expect(spareLastServiceLine({ date: "2026-12-01", daysAgo: 1, km: 110000 })).toBe("Last service: 2026-12-01 (1 day ago), 110,000 km");
  });

  it("treats an open Oil Change card as service pending and overdue only after 24 hours", async () => {
    const { spareServiceOverdue } = await import("../src/lib/spares-jobs");
    const opened = new Date("2027-01-01T08:00:00.000Z");
    expect(spareServiceOverdue(opened, "OPEN", new Date("2027-01-02T07:59:00.000Z"))).toBe(false);
    expect(spareServiceOverdue(opened, "OPEN", new Date("2027-01-02T08:00:00.000Z"))).toBe(true);
    expect(spareServiceOverdue(opened, "CLOSED", new Date("2027-01-03T08:00:00.000Z"))).toBe(false);
  });
});
