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
    expect(find("SWALEH")?.suggested).toBe("SWALEH TRANSPORTERS");
  });

  it("groups the live usage counts and prefers fuller or tidied names", () => {
    const usage = `Anzal 3; PROFITFORM COMPANY 1; FAIZ/GIRAFFE FORWARDERS 2; FATHUDIN 7; TIBA FREIGHT 1; Abdihakim 3; ORYX/MOHA EPZ 5; ABDI HAKIM KRA 29; Moody trucks 2; PWANI HAULIERS 1; STARSET LOGISTICS 1; ODAK 9; CARGOKING 56; Moody 1; SWALEH TRANSPORTERS/SWALEH 1; YUSUF 2; WANAICHI 1; BULLE/CKING 9; WEST COAST CHOPPERS 21; GOLDEN BOY /SAEED 4; KIMZE 2; GIRAFFE FORWARDERS 4; MZEE ALI 7; SHUKRI KAHIN 1; ZEE LOGISTIC 3; YUSUF/NEXUS 1; ABDINASIR 7; WEE LOGISTIC 28; LYDIA 7; CARGOKING EXPRESS LTD 4; DEFKO GREEN 1; Summer 3; MERYAM 4; MERYAM/CKING 8; MOHAMED KHALID 8; HUDE 11; OMAR 5; Hudheifa 1; SUSAN 29; Shukri 1; BAHCHU TRADING 1; LYDIA/RALYNN INVESTMENT 19; SHABIBI 5; MOODY 37; AMEY AHMED 58; SHUKRI 15; Adan reys 27; WANAINCHI 3; BLUELIME 1; ALI XIRSI 9; MASIMBA 12; KIMZEE 17; BULLE 5; ABDI HAKIM KR 1; Cargoking 3; LOGIC 5; YUSSUF ABDULLAHI 3; SUMRA LOGISTICS 1; MISKI 5; MOHAMED EPZ 3; Sifa 1; DOMINIC 13; MIRAJ CITYLINK 4; AON HAULIERS 1; SUMRA 3; HUDHEIFA 5; SWALEH 19; CargoKing 4; DEFKO GREEN LTD 1; MOMDA ENTERPRISES 1; OSMAN 7; MOHAMED TYRE 5; ABDISALAM 5; Focus 30; YUSSUF J. ABDI 5; FUAT 7; Mct 1; SALIM 29; ISMAIL ORANGE 17; Nexus 21; LIBAN MOHAMED 7; GOLDEN BOY 11; MASIMBA/PORT SYNERGY 16; BSH Logistics 1; TIBA 1; ALI HASHI/MIRAJCITYLINK 2; Omar 2; WESBAR 21; KASSAM HAULIERS 1; Cargoking Express Ltd 40; ANZAL 14; NEXUS 9; Cargoking Express Limited 72; HASHIM 9; BLUE LIME LTD 1; SULEIMAN ABDI 9; ADAN REYS 11; FASTGATE 13; Mohamed epz 1; ANZAL(CKING) 35; MOHAMAD KHALID 2; YUSUF ABDULLAHI 31; Mohammed Harith 1; SIFA 21; FIRST GATE 2`;
    const rows = usage.split(";").map((part) => {
      const match = part.trim().match(/^(.*) (\d+)$/);
      return { name: match?.[1] || part.trim(), uses: Number(match?.[2] || 1) };
    });
    const groups = buildSimilarNameGroups(rows);
    const find = (name: string) => groups.find((group) => group.names.some((item) => item.toUpperCase() === name.toUpperCase()));
    expect(find("HUDE")?.suggested).toBe("HUDHEIFA");
    expect(find("SWALEH")?.suggested).toBe("SWALEH TRANSPORTERS");
    expect(find("CARGOKING")?.suggested).toBe("CARGOKING EXPRESS LTD");
    expect(find("KIMZE")?.suggested).toBe("KIMZEE");
    expect(find("WANAICHI")?.names).toEqual(expect.arrayContaining(["WANAICHI", "WANAINCHI"]));
    expect(groups.length).toBeGreaterThan(10);
  });
});
