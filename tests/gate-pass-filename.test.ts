import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { gatePassFileName, gatePassShareStem } from "../src/lib/field-loading";
import { gatePassPdf } from "../src/lib/gate-pass-pdf";
import { PDFDocument } from "pdf-lib";

const naval = {
  consignee: "NAVAL 032",
  blNumber: "142654190032",
  container: "CSNU2488260",
  truck: "KDW217W",
};

describe("gate pass share file name", () => {
  it("builds the owner example from consignee, BL digits, container and plate", () => {
    expect(gatePassShareStem([naval])).toBe("NAVAL 032 CSNU2488260 - KDW217W");
    expect(gatePassFileName("CGP-20270101-005", [naval])).toBe("NAVAL 032 CSNU2488260 - KDW217W.pdf");
  });

  it("uses the first word of the consignee and the last three BL digits", () => {
    expect(gatePassShareStem([{ consignee: "Naval Trading Co", blNumber: "280409032", container: "csnu2488260", truck: "kdw 217w" }])).toBe("NAVAL 032 CSNU2488260 - KDW217W");
  });

  it("lists every container and plate when the slip shares consignee and BL", () => {
    expect(gatePassFileName("CGP-1", [
      naval,
      { consignee: "NAVAL", blNumber: "142654190032", container: "CSNU1111111", truck: "KDA 100A" },
    ])).toBe("NAVAL 032 CSNU2488260 - KDW217W, CSNU1111111 - KDA100A.pdf");
  });

  it("uses the first line and +N more when consignees are mixed", () => {
    expect(gatePassFileName("CGP-1", [
      naval,
      { consignee: "MILKY", blNumber: "280409862", container: "TGHU1602906", truck: "KDB201C" },
      { consignee: "FULLZE", blNumber: "280409047", container: "OOLU0531940", truck: "KDC301E" },
    ])).toBe("NAVAL 032 CSNU2488260 - KDW217W +2 more.pdf");
  });

  it("writes LOOSE in place of a container number", () => {
    expect(gatePassFileName("CGP-1", [{ consignee: "Harbour Mills", blNumber: "DEMOBL-LOOSE-185", container: "", truck: "KDA200B" }])).toBe("HARBOUR 185 LOOSE - KDA200B.pdf");
  });

  it("strips filesystem characters and collapses spaces", () => {
    expect(gatePassShareStem([{ consignee: "Na/val*", blNumber: "BL-032", container: "CSNU 2488260", truck: "KDW:217W" }])).toBe("NAVAL 032 CSNU2488260 - KDW217W");
  });

  it("falls back to the slip title when consignee, BL digits or plate are missing", () => {
    expect(gatePassFileName("CGP-20270101-005")).toBe("CARGOKING DELIVERY GATE PASS CGP-20270101-005.pdf");
    expect(gatePassFileName("CGP-20270101-005", [{ consignee: "—", blNumber: "142654190032", container: "CSNU2488260", truck: "KDW217W" }])).toBe("CARGOKING DELIVERY GATE PASS CGP-20270101-005.pdf");
    expect(gatePassFileName("CGP-20270101-005", [{ consignee: "NAVAL", blNumber: "FOCUS-CFS", container: "CSNU2488260", truck: "KDW217W" }])).toBe("CARGOKING DELIVERY GATE PASS CGP-20270101-005.pdf");
    expect(gatePassFileName("CGP-20270101-005", [{ consignee: "NAVAL", blNumber: "142654190032", container: "CSNU2488260", truck: "" }])).toBe("CARGOKING DELIVERY GATE PASS CGP-20270101-005.pdf");
  });

  it("caps a long shared name and appends +N more", () => {
    const lines = Array.from({ length: 8 }, (_, index) => ({
      consignee: "NAVAL",
      blNumber: "142654190032",
      container: `CSNU248826${index}`,
      truck: `KDW217${index}`,
    }));
    const name = gatePassFileName("CGP-1", lines);
    expect(name.endsWith(".pdf")).toBe(true);
    expect(name.replace(/\.pdf$/, "").length).toBeLessThanOrEqual(120);
    expect(name).toMatch(/\+\d+ more\.pdf$/);
    expect(name.startsWith("NAVAL 032 CSNU2488260 - KDW2170")).toBe(true);
  });

  it("sets the PDF document title to the share name and keeps the printed heading", async () => {
    const pdf = await gatePassPdf({
      reference: "CGP-20270101-005",
      location: "FOCUS CFS",
      preparedAt: new Date("2027-01-01T08:00:00.000Z"),
      preparedBy: "Screen Admin",
      notes: "",
      lines: [{ blNumber: "142654190032", container: "CSNU2488260", consignee: "NAVAL 032", destination: "NAIROBI", truck: "KDW217W", notes: "" }],
    });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getTitle()).toBe("NAVAL 032 CSNU2488260 - KDW217W");
    const file = join(mkdtempSync(join(tmpdir(), "gate-pass-name-")), "pass.pdf");
    writeFileSync(file, pdf);
    const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
    expect(text).toContain("CARGOKING DELIVERY GATE PASS");
    expect(text).toContain("CGP-20270101-005");
  });
});
