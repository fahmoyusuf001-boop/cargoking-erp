import { describe, expect, it } from "vitest";
import { contentDisposition, doPdfName, downloadRequested, filenameFromDisposition, pdfFileName, safeViewSrc, statementPdfName, viewerBackTarget, withDownload } from "../src/lib/file-download";

describe("document download names", () => {
  it("names a statement and a delivery order", () => {
    expect(statementPdfName("KAISH", "2026-12-13")).toBe("Statement_KAISH_2026-12-13.pdf");
    expect(doPdfName("142604414717", "SUMMER")).toBe("DO_142604414717_SUMMER.pdf");
  });

  it("serves a real PDF as an attachment only when downloading", () => {
    expect(contentDisposition("application/pdf", "Statement_KAISH_2026-12-13.pdf", false)).toBe('inline; filename="Statement_KAISH_2026-12-13.pdf"; filename*=UTF-8\'\'Statement_KAISH_2026-12-13.pdf');
    expect(contentDisposition("application/pdf", "KDT071R 01-01-2027 JC-2027-0001.pdf", false)).toContain('filename="KDT071R 01-01-2027 JC-2027-0001.pdf"');
    expect(contentDisposition("application/pdf", "KDT071R 01-01-2027 JC-2027-0001.pdf", false)).toContain("filename*=UTF-8''KDT071R%2001-01-2027%20JC-2027-0001.pdf");
    expect(contentDisposition("application/pdf", "Statement_KAISH_2026-12-13.pdf", true)).toMatch(/^attachment;/);
    expect(downloadRequested("https://erp.example/api/export/accounting?format=pdf&download=1")).toBe(true);
    expect(withDownload("/api/export/charges?bl=1&format=pdf")).toBe("/api/export/charges?bl=1&format=pdf&download=1");
  });

  it("uses the server filename for the title, download and share", () => {
    expect(filenameFromDisposition('inline; filename="Awaiting_Discharge_2026-12-13.pdf"')).toBe("Awaiting_Discharge_2026-12-13.pdf");
    expect(filenameFromDisposition('inline; filename="KDT071R 01-01-2027 JC-2027-0001.pdf"; filename*=UTF-8\'\'KDT071R%2001-01-2027%20JC-2027-0001.pdf')).toBe("KDT071R 01-01-2027 JC-2027-0001.pdf");
    expect(pdfFileName(["Awaiting_Discharge", "2026-12-13"])).toBe("Awaiting_Discharge_2026-12-13.pdf");
  });

  it("closes a tab the app opened, otherwise goes back or home", () => {
    expect(viewerBackTarget({ openedByApp: true, historyLength: 1, referrer: "", origin: "https://erp.cargokingexp.co.ke" })).toBe("close");
    expect(viewerBackTarget({ openedByApp: false, historyLength: 3, referrer: "", origin: "https://erp.cargokingexp.co.ke" })).toBe("back");
    expect(viewerBackTarget({ openedByApp: false, historyLength: 1, referrer: "https://erp.cargokingexp.co.ke/updates?tab=discharge", origin: "https://erp.cargokingexp.co.ke" })).toBe("/updates?tab=discharge");
    expect(viewerBackTarget({ openedByApp: false, historyLength: 1, referrer: "", origin: "https://erp.cargokingexp.co.ke" })).toBe("/");
  });

  it("refuses a viewer path that leaves the app", () => {
    expect(safeViewSrc("/api/export/accounting?format=pdf")).toBe("/api/export/accounting?format=pdf");
    expect(safeViewSrc("https://evil.example/file.pdf")).toBeNull();
    expect(safeViewSrc("//evil.example/file.pdf")).toBeNull();
  });
});
