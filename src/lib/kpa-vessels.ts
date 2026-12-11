import { inflateRawSync } from "zlib";

/** Public KPA pages that publish vessel lists. There is no robots.txt; these indexes are not disallowed. */
export const KPA_EXPECTED_PAGE = "https://kpa.co.ke/FourteenDaysList";
export const KPA_MOVEMENT_PAGE = "https://kpa.co.ke/ShippingMovement";

export type VesselStatus = "EXPECTED" | "AT_ANCHORAGE" | "BERTHED" | "DISCHARGING" | "SAILED" | "NOT_FOUND" | "CHECK_FAILED";

export type VesselSighting = {
  name: string;
  voyage: string;
  status: Exclude<VesselStatus, "NOT_FOUND" | "CHECK_FAILED">;
  berth: string;
  source: "expected" | "movement";
  eta?: string | null;
};

export type KpaDownload = { title: string; posted: string; url: string; kind: "xlsx" | "docx" | "other" };

const STATUS_RANK: Record<VesselSighting["status"], number> = {
  DISCHARGING: 5,
  BERTHED: 4,
  AT_ANCHORAGE: 3,
  SAILED: 2,
  EXPECTED: 1,
};

export function vesselStatusLabel(status: string, berth?: string | null): string {
  if (status === "NOT_FOUND") return "Not confirmed online";
  if (status === "CHECK_FAILED") return "check failed";
  if (status === "BERTHED") return berth ? `Berthed ${berth}` : "Berthed";
  if (status === "AT_ANCHORAGE") return "At anchorage";
  if (status === "DISCHARGING") return "Discharging";
  if (status === "SAILED") return "Sailed";
  if (status === "EXPECTED") return "Expected";
  return "check failed";
}

export function vesselChangeNotice(previous: string | null | undefined, next: string): "berth" | "discharge" | null {
  if (next === "BERTHED" && previous !== "BERTHED") return "berth";
  if (next === "DISCHARGING" && previous !== "DISCHARGING") return "discharge";
  return null;
}

export function normToken(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function parseKpaDownloadIndex(html: string): KpaDownload[] {
  const rows: KpaDownload[] = [];
  const pattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const row = match[1];
    const href = row.match(/href="(https?:\/\/[^"]+)"/i)?.[1] || "";
    if (!href) continue;
    const title = row.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const posted = row.match(/(\d{1,2}\s+[A-Za-z]+\s+\d{4})/)?.[1] || "";
    const lower = href.toLowerCase();
    const kind = lower.endsWith(".xlsx") || lower.endsWith(".xls") ? "xlsx" : lower.endsWith(".docx") || lower.endsWith(".doc") ? "docx" : "other";
    rows.push({ title, posted, url: href, kind });
  }
  return rows;
}

export function latestDownload(rows: KpaDownload[], kind: "xlsx" | "docx"): KpaDownload | null {
  return rows.find((row) => row.kind === kind) || null;
}

export function htmlTableRows(html: string): string[][] {
  const rows: string[][] = [];
  const pattern = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    const cells = [...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      cell[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    );
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}

function headerIndex(header: string[], pattern: RegExp): number {
  return header.findIndex((cell) => pattern.test(cell));
}

/** Rows from the 14-day workbook. A missing vessel/voyage header means the sheet format changed. */
function sheetDate(value: string): string | null {
  const match = value.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (!match) return null;
  return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

export function parseExpectedSheet(rows: string[][]): VesselSighting[] {
  let nameCol = -1;
  let voyageCol = -1;
  let etaCol = -1;
  const sightings: VesselSighting[] = [];
  for (const row of rows) {
    const cells = row.map((cell) => (cell || "").replace(/\s+/g, " ").trim());
    const joined = cells.join(" ").toUpperCase();
    if (joined.includes("VESSEL") && joined.includes("VOYAGE")) {
      nameCol = headerIndex(cells, /vessel\s*name/i);
      voyageCol = headerIndex(cells, /voyage/i);
      etaCol = headerIndex(cells, /^eta\b/i);
      continue;
    }
    if (nameCol < 0 || voyageCol < 0) continue;
    const name = cells[nameCol] || "";
    const voyage = cells[voyageCol] || "";
    if (!/[A-Za-z]/.test(name) || /^\d+$/.test(name)) continue;
    if (/vessels|waiters|tides|remarks/i.test(name) && !voyage) continue;
    sightings.push({ name, voyage, status: "EXPECTED", berth: "", source: "expected", eta: etaCol >= 0 ? sheetDate(cells[etaCol] || "") : null });
  }
  if (nameCol < 0) throw new Error("14-day list format changed");
  return sightings;
}

export function portArrival(sightings: VesselSighting[], name: string, voyage: string): string | null {
  const wanted = normToken(name);
  const hit = sightings.find((row) => row.eta && normToken(row.name) === wanted && voyagesMatch(voyage, row.voyage));
  return hit?.eta || null;
}

const BERTH_LINE = /^(?:\d{1,2}(?:\.[NS])?|\d{1,2}[NS]|MBK\([NCS]\)|K\.O\.T.*|S\.?O\.?\s*T|SECO|OLD PORT|E\/POINT|PORT REITZ|AMG|NLW|SLW|MTG|LWT.*|F\/B)$/i;
const DATE_LINE = /^\d{1,2}\.\d{1,2}(?:\.\d{2,4})?$/;
const SECTION = /^(waiters|buoys|anchorage|agol|arrested vessels|restrained vessels|tides|duty pilots|movements)\b/i;

function vesselName(line: string): string {
  return line.replace(/\s+\d{1,2}\.\d{1,2}(?:\.\d{2,4})?$/, "").replace(/\s+/g, " ").trim();
}

function looksLikeVessel(line: string): boolean {
  const name = vesselName(line);
  if (name.length < 3 || !/[A-Za-z]/.test(name)) return false;
  if (BERTH_LINE.test(name) || DATE_LINE.test(name) || SECTION.test(name)) return false;
  if (/kenya ports|shipping movement|port position|duty harbour|managing director|tel\.|e-mail|channel|high water|h\.w|l\.w|berth no|date arrd/i.test(name)) return false;
  if (/from\s+.+\s+to\s+/i.test(line)) return false;
  return true;
}

/** Daily shipping movement text. Planned "to Sea" moves are not treated as sailed. */
export function parseMovementText(text: string): VesselSighting[] {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!lines.some((line) => /berth/i.test(line)) || !lines.some((line) => /vessel/i.test(line))) {
    throw new Error("shipping movement format changed");
  }
  const sightings: VesselSighting[] = [];
  let section: "berth" | "anchorage" | "agol" | "skip" = "berth";
  let berth = "";
  const push = (name: string, status: VesselSighting["status"], at: string) => {
    const clean = vesselName(name);
    if (!looksLikeVessel(clean)) return;
    sightings.push({ name: clean, voyage: "", status, berth: at, source: "movement" });
  };
  for (const line of lines) {
    if (/^anchorage\b/i.test(line) || /^buoys\b/i.test(line)) {
      section = "anchorage";
      berth = "";
      continue;
    }
    if (/^agol\b/i.test(line)) {
      section = "agol";
      berth = "AGOL";
      continue;
    }
    if (SECTION.test(line) || /^mombasa port position/i.test(line)) {
      section = "skip";
      berth = "";
      continue;
    }
    if (section === "skip") continue;
    if (/discharging/i.test(line) && looksLikeVessel(line)) {
      push(line.replace(/discharging/i, ""), "DISCHARGING", berth);
      continue;
    }
    if (section === "anchorage") {
      if (/^['"“‘].+['"”’]$/.test(line)) {
        berth = line.replace(/['"“”‘’]/g, "");
        continue;
      }
      if (looksLikeVessel(line)) push(line, "AT_ANCHORAGE", berth || "Anchorage");
      continue;
    }
    if (section === "agol") {
      if (looksLikeVessel(line)) push(line, "BERTHED", "AGOL");
      continue;
    }
    const bare = line.replace(/\.$/, "");
    if (BERTH_LINE.test(bare)) {
      berth = bare;
      continue;
    }
    if (DATE_LINE.test(line)) continue;
    if (looksLikeVessel(line)) push(line, "BERTHED", berth);
  }
  return sightings;
}

export function docxParagraphs(xml: string): string {
  const paragraphs = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((paragraph) =>
    [...paragraph[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((text) => text[1]).join(""),
  );
  return paragraphs.map((line) => line.trim()).filter(Boolean).join("\n");
}

export function readZipText(buffer: Buffer, entryName: string): string {
  const eocd = buffer.lastIndexOf(Buffer.from("PK\u0005\u0006", "latin1"));
  if (eocd < 0) throw new Error("not a zip");
  const count = buffer.readUInt16LE(eocd + 10);
  let pointer = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(pointer) !== 0x02014b50) throw new Error("bad central directory");
    const method = buffer.readUInt16LE(pointer + 10);
    const compressedSize = buffer.readUInt32LE(pointer + 20);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const name = buffer.subarray(pointer + 46, pointer + 46 + nameLength).toString("utf8");
    if (name === entryName) {
      const localName = buffer.readUInt16LE(localOffset + 26);
      const localExtra = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localName + localExtra;
      const data = buffer.subarray(start, start + compressedSize);
      if (method === 0) return data.toString("utf8");
      if (method === 8) return inflateRawSync(data).toString("utf8");
      throw new Error("unsupported zip compression");
    }
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error("entry missing");
}

export function voyagesMatch(fileVoyage: string, listedVoyage: string): boolean {
  const file = normToken(fileVoyage);
  const listed = normToken(listedVoyage);
  if (!file || !listed) return false;
  return listed.includes(file) || file.includes(listed);
}

/** Match name and voyage. A name hit with a different voyage is not a match. */
export function matchVessel(sightings: VesselSighting[], name: string, voyage: string): VesselSighting | null {
  const wanted = normToken(name);
  if (!wanted || !normToken(voyage)) return null;
  const named = sightings.filter((row) => normToken(row.name) === wanted);
  const matched = named.filter((row) => row.source === "movement" || voyagesMatch(voyage, row.voyage));
  if (!matched.length) return null;
  return matched.sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status])[0];
}
