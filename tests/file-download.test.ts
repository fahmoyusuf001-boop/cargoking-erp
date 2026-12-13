import { describe, expect, it } from "vitest";
import { contentDisposition, doPdfName, downloadRequested, safeViewSrc, statementPdfName, withDownload } from "../src/lib/file-download";

describe("document download names", () => {
  it("names a statement and a delivery order", () => {
    expect(statementPdfName("KAISH", "2026-12-13")).toBe("Statement_KAISH_2026-12-13.pdf");
    expect(doPdfName("142604414717", "SUMMER")).toBe("DO_142604414717_SUMMER.pdf");
  });

  it("serves a real PDF as an attachment only when downloading", () => {
    expect(contentDisposition("application/pdf", "Statement_KAISH_2026-12-13.pdf", false)).toBe('inline; filename="Statement_KAISH_2026-12-13.pdf"');
    expect(contentDisposition("application/pdf", "Statement_KAISH_2026-12-13.pdf", true)).toMatch(/^attachment;/);
    expect(downloadRequested("https://erp.example/api/export/accounting?format=pdf&download=1")).toBe(true);
    expect(withDownload("/api/export/charges?bl=1&format=pdf")).toBe("/api/export/charges?bl=1&format=pdf&download=1");
  });

  it("refuses a viewer path that leaves the app", () => {
    expect(safeViewSrc("/api/export/accounting?format=pdf")).toBe("/api/export/accounting?format=pdf");
    expect(safeViewSrc("https://evil.example/file.pdf")).toBeNull();
    expect(safeViewSrc("//evil.example/file.pdf")).toBeNull();
  });
});
