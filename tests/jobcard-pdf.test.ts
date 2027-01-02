import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { contentDisposition, filenameFromDisposition } from "../src/lib/file-download";
import {
  spareAntiTheftPdfFileName,
  spareCleanJobCardNumber,
  spareEatFileDay,
  spareInspectionPdfFileName,
  spareJobCardPdfFileName,
  spareJobPdfParts,
  spareJobPdfTotal,
} from "../src/lib/spares-jobs";
import { spareJobCardPdf } from "../src/lib/spares-pdf";

const openedAt = new Date("2027-01-01T17:35:11.241Z");

const lines = [
  { name: "Brake booster – Trailer", code: "BRK-T-0001", qty: 1, unitPriceKes: 2000, oldPartReturned: true, oldPartQty: 1, noOldPart: false, noOldPartReason: null, status: "APPROVED" },
  { name: "Brake booster – Trailer", code: "BRK-T-0001", qty: 1, unitPriceKes: 2000, oldPartReturned: false, oldPartQty: 0, noOldPart: false, noOldPartReason: null, status: "REJECTED" },
  { name: "Brake booster – Trailer", code: "BRK-T-0001", qty: 1, unitPriceKes: 2000, oldPartReturned: false, oldPartQty: 0, noOldPart: false, noOldPartReason: null, status: "REJECTED" },
  { name: "Brake booster – Trailer", code: "BRK-T-0001", qty: 1, unitPriceKes: 2000, oldPartReturned: false, oldPartQty: 0, noOldPart: false, noOldPartReason: null, status: "REJECTED" },
];

describe("job card PDF names and billed parts", () => {
  it("names the job card PDF from plate, opened day in EAT, and job card number", () => {
    expect(spareEatFileDay(openedAt)).toBe("01-01-2027");
    expect(spareJobCardPdfFileName({ plate: "KDT071R", openedAt, number: "JC-2027-0001" })).toBe("KDT071R 01-01-2027 JC-2027-0001.pdf");
    expect(spareJobCardPdfFileName({ plate: "KDT071R", openedAt, number: "JC-J2027-0001" })).toBe("KDT071R 01-01-2027 JC-2027-0001.pdf");
    expect(spareCleanJobCardNumber("JC-J2027-0001")).toBe("JC-2027-0001");
    expect(spareInspectionPdfFileName({ plate: "KDT071R", inspectedAt: openedAt })).toBe("KDT071R 01-01-2027 Inspection.pdf");
    expect(spareAntiTheftPdfFileName(openedAt)).toBe("Anti-theft 01-01-2027.pdf");
    const header = contentDisposition("application/pdf", "KDT071R 01-01-2027 JC-2027-0001.pdf", false);
    expect(filenameFromDisposition(header)).toBe("KDT071R 01-01-2027 JC-2027-0001.pdf");
  });

  it("counts only the approved issue and leaves rejected duplicates off the total", () => {
    expect(spareJobPdfParts(lines).billed).toHaveLength(1);
    expect(spareJobPdfParts(lines).rejected).toHaveLength(3);
    expect(spareJobPdfTotal(lines)).toBe(2000);
  });

  it("prints one approved brake booster and a rejected section with no amounts", async () => {
    const pdf = await spareJobCardPdf({
      detail: {
        number: "JC-2027-0001",
        plate: "KDT071R",
        ownerName: "CARGOKING EXPRESS LTD",
        trailerNo: "",
        driverName: "Driver",
        driverPhone: "0700000000",
        mechanicName: "Mechanic",
        mechanicPhone: "",
        supervisorName: "Supervisor",
        supervisorPhone: "",
        odometerKm: 120000,
        complaint: "Brakes",
        findings: "Booster",
        workDone: "Replaced booster",
        timeIn: openedAt,
        timeOut: null,
        openedByName: "Clerk",
        openedAt,
        approvedByName: "Ali",
        approvedAt: openedAt,
        closedByName: "Clerk",
        closedAt: openedAt,
        inspectionReport: "Brakes checked. Recheck booster on the next visit.",
        lines,
      },
      photos: [],
      signatures: [],
    });
    const text = pdf.toString("latin1");
    expect(text).toContain("KDT071R 01-01-2027 JC-2027-0001");
    expect(text).not.toContain("JC-J2027");
    expect(text).not.toContain("AYG AUTO SPARES JC-");
    const { extractText } = await import("unpdf");
    const extracted = await extractText(new Uint8Array(pdf), { mergePages: true });
    const body = Array.isArray(extracted.text) ? extracted.text.join("\n") : String(extracted.text || "");
    expect(body).toContain("Brake booster");
    expect(body).toContain("Total KES 2,000");
    expect(body).toContain("Rejected requests");
    expect(body.match(/KES 2,000/g)?.length).toBe(2);
    expect(body).not.toContain("old part missing");
  });

  it("uses the new share name on the job card, inspection, and PDF routes", () => {
    expect(readFileSync("src/app/(app)/spares/jobs/[id]/page.tsx", "utf8")).toContain("spareJobCardPdfFileName");
    expect(readFileSync("src/app/api/spares/jobs/pdf/route.ts", "utf8")).toContain("spareJobCardPdfFileName");
    expect(readFileSync("src/app/api/inspection/pdf/route.ts", "utf8")).toContain("spareInspectionPdfFileName");
    expect(readFileSync("src/app/(app)/spares/jobs/theft/page.tsx", "utf8")).toContain("spareAntiTheftPdfFileName");
    expect(readFileSync("src/app/(app)/spares/jobs/[id]/page.tsx", "utf8")).toContain("Rejected requests");
  });
});
