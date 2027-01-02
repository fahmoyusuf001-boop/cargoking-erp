import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { deflateRawSync } from "zlib";
import {
  docxParagraphs,
  htmlTableRows,
  latestDownload,
  matchVessel,
  parseExpectedSheet,
  parseKpaDownloadIndex,
  parseMovementText,
  readZipText,
  vesselChangeNotice,
  vesselStatusLabel,
} from "../src/lib/kpa-vessels";
import { etaAlert, fieldChanges, filePhase } from "../src/lib/office";

const fixture = (name: string) => readFileSync(path.join(process.cwd(), "tests/fixtures/kpa", name), "utf8");

function zipWith(entry: string, text: string): Buffer {
  const name = Buffer.from(entry);
  const data = deflateRawSync(Buffer.from(text));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(Buffer.from(text).length, 24);
  central.writeUInt16LE(name.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + name.length, 12);
  eocd.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, eocd]);
}

describe("KPA public vessel lists", () => {
  it("reads the newest spreadsheet and movement document from the HTML indexes", () => {
    const expected = parseKpaDownloadIndex(fixture("fourteen-index.html"));
    const movement = parseKpaDownloadIndex(fixture("movement-index.html"));
    expect(latestDownload(expected, "xlsx")?.url).toContain("example.xlsx");
    expect(latestDownload(movement, "docx")?.url).toContain("example.docx");
    expect(parseKpaDownloadIndex(fixture("broken-index.html"))).toEqual([]);
  });

  it("parses expected vessels from a saved HTML table and does not guess a different voyage", () => {
    const sightings = parseExpectedSheet(htmlTableRows(fixture("expected-vessels.html")));
    expect(sightings.map((row) => row.name)).toEqual(["XIN HUANG PU", "MSC TURIN III", "LYRA"]);
    expect(matchVessel(sightings, "Xin Huang Pu", "225W")?.status).toBe("EXPECTED");
    expect(matchVessel(sightings, "MSC TURIN III", "IB648A")?.voyage).toContain("IB648A");
    expect(matchVessel(sightings, "Xin Huang Pu", "999Z")).toBeNull();
    expect(matchVessel(sightings, "Unknown Star", "1")).toBeNull();
    expect(vesselStatusLabel("NOT_FOUND")).toBe("Not confirmed online");
    expect(vesselStatusLabel("CHECK_FAILED")).toBe("check failed");
  });

  it("reads berth and anchorage from the movement fixture and ignores a planned sailing", () => {
    const text = fixture("movement.html").replace(/<[^>]+>/g, "\n");
    const sightings = parseMovementText(text);
    expect(sightings.find((row) => row.name === "Kota Gadang")).toMatchObject({ status: "BERTHED", berth: "16" });
    expect(sightings.find((row) => row.name === "Ocean Trader")).toMatchObject({ status: "AT_ANCHORAGE" });
    expect(sightings.find((row) => row.name === "Elmar")).toMatchObject({ status: "BERTHED", berth: "AGOL" });
    expect(sightings.some((row) => row.name === "Msc Sky II")).toBe(false);
    expect(sightings.some((row) => row.status === "SAILED")).toBe(false);
    expect(matchVessel(sightings, "Queen River", "1")?.status).toBe("DISCHARGING");
    expect(vesselChangeNotice("EXPECTED", "BERTHED")).toBe("berth");
    expect(vesselChangeNotice("BERTHED", "DISCHARGING")).toBe("discharge");
    expect(vesselChangeNotice("BERTHED", "BERTHED")).toBeNull();
    const xml = `<w:p><w:t>BERTH</w:t></w:p><w:p><w:t>VESSELS</w:t></w:p><w:p><w:t>16.</w:t></w:p><w:p><w:t>Kota Gadang</w:t></w:p>`;
    expect(readZipText(zipWith("word/document.xml", xml), "word/document.xml")).toContain("Kota Gadang");
    expect(parseMovementText(docxParagraphs(xml)).some((row) => row.name === "Kota Gadang")).toBe(true);
  });
});

describe("file phase and ETA alerts", () => {
  it("keeps gate-in optional and starts storage only after gate-in", () => {
    expect(filePhase({})).toBe("awaiting");
    expect(filePhase({ dischargeDate: "2026-12-10" })).toBe("discharged");
    expect(filePhase({ dischargeDate: "2026-12-10", gateInDate: "2026-12-12" })).toBe("gated-in");
    expect(etaAlert("2026-12-12", null, "2026-12-10")).toBe("in-2-days");
    expect(etaAlert("2026-12-10", null, "2026-12-10")).toBe("today");
    expect(etaAlert("2026-12-09", null, "2026-12-10")).toBe("passed");
    expect(etaAlert("2026-12-09", "2026-12-10", "2026-12-11")).toBeNull();
    expect(fieldChanges({ ETA: "2026-12-01", Vessel: "A" }, { ETA: "2026-12-03", Vessel: "A" })).toEqual(["ETA: 2026-12-01 -> 2026-12-03"]);
  });
});
