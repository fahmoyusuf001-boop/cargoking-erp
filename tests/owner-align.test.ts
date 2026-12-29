import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSimilarNameGroups } from "../src/lib/owner-align";
import { canonicalOwnerCompanyName } from "../src/lib/transport";
import { fleetOwnerFromCompany } from "../src/lib/transport";

const csv = readFileSync(new URL("./fixtures/similar-owner-names.csv", import.meta.url), "utf8");

function csvStats() {
  const lines = csv.trim().split(/\r?\n/).slice(1);
  return lines.map((line) => {
    const cols: string[] = [];
    let current = "";
    let quoted = false;
    for (const char of line) {
      if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) {
        cols.push(current);
        current = "";
      } else current += char;
    }
    cols.push(current);
    return { name: cols[2], uses: Number(cols[3] || 0) || 1, group: cols[0], match: cols[1] };
  });
}

describe("similar name alignment", () => {
  it("maps every Cargoking spelling to CARGOKING EXPRESS LTD and keeps the internal fleet key", () => {
    for (const name of ["CARGOKING", "Cargoking", "CargoKing", "Cargoking Express Ltd", "Cargoking Express Limited", "CARGOKING EXPRESS LTD"]) {
      expect(canonicalOwnerCompanyName(name)).toBe("CARGOKING EXPRESS LTD");
      expect(fleetOwnerFromCompany(name)).toEqual({ ownerCompany: "CARGOKING", ownerOther: null });
    }
    expect(canonicalOwnerCompanyName("Nexus")).toBe("NEXUS");
    expect(fleetOwnerFromCompany("Nexus")).toEqual({ ownerCompany: "NEXUS", ownerOther: null });
  });

  it("groups the live CSV names and suggests one name for each group", () => {
    const rows = csvStats();
    const groups = buildSimilarNameGroups(rows.map((row) => ({ name: row.name, uses: row.uses })));
    const summary = groups.map((group) => `${group.suggested} <= ${group.names.join(" | ")}`);
    expect(summary.length).toBeGreaterThan(8);
    const find = (name: string) => groups.find((group) => group.names.some((item) => item.toUpperCase() === name.toUpperCase()));
    expect(find("CARGOKING")?.suggested).toBe("CARGOKING EXPRESS LTD");
    expect(find("Cargoking Express Limited")?.names.map((name) => name.toUpperCase())).toEqual(expect.arrayContaining(["CARGOKING", "CARGOKING EXPRESS LTD"]));
    expect(find("ADAN REYS")).toBeUndefined();
    expect(find("ABDI HAKIM KR")?.suggested).toBe("ABDI HAKIM KRA");
    expect(find("YUSUF ABDULLAHI")?.suggested).toBe("YUSUF ABDULLAHI");
    expect(find("MOHAMED KHALID")?.suggested).toBe("MOHAMED KHALID");
    expect(find("HUDHEIFA")?.suggested).toBe("HUDHEIFA");
    expect(find("SHUKRI")?.suggested).toBe("SHUKRI KAHIN");
    expect(find("ANZAL")?.names).toEqual(expect.arrayContaining(["ANZAL", "ANZAL(CKING)"]));
    expect(find("LYDIA")?.suggested).toBe("LYDIA/RALYNN INVESTMENT");
    expect(find("NEXUS")).toBeUndefined();
    expect(find("ALI XIRSI")).toBeUndefined();
    expect(find("YUSSUF J. ABDI")).toBeUndefined();
    expect(find("HUDE")?.suggested).toBe("HUDHEIFA");
    expect(find("MOHAMED EPZ")?.names).toEqual(expect.arrayContaining(["MOHAMED EPZ", "ORYX/MOHA EPZ"]));
  });
});
