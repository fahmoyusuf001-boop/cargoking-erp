import { describe, expect, it } from "vitest";
import { linesFromSheet } from "../src/lib/duty/packing";
import { parseIdfText } from "../src/lib/duty/idf";
import { canUseCustoms, makePrincipal, officeLinks } from "../src/lib/permissions";
import { calcDuty } from "../src/lib/duty/engine";
import { execFileSync } from "node:child_process";
import { expectedFreight, freightWarning, parseContainers } from "../src/lib/duty/freight";
import { hsAdvice, icmsCode, looseDutyPreset } from "../src/lib/duty/hs";
import { calcLoose } from "../src/lib/duty/loose";
import { lookupCurrentRate } from "../src/lib/duty/rates";
import { crossCheckLines } from "../src/lib/duty/crosscheck";

const LINES = [
  { desc: "PIPE THREADING MACHINE", hs: "84597000", gw: 2602, fob: 1400, duty: 0 },
  { desc: "GRINDING WHEEL", hs: "68042200", gw: 1000, fob: 250, duty: 0.25 },
  { desc: "OTHER", hs: "73089099", gw: 24144, fob: 15678.8, duty: 0.35, spec: 350 },
];
const PARAMS = { fx: 129.39, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 };

describe("customs desk access", () => {
  it("shows the heading only to Customs Desk, Admin and Super Admin", () => {
    const updates = makePrincipal(["UPDATES"]);
    const customs = makePrincipal(["CUSTOMS"]);
    const admin = makePrincipal(["OWNER"]);
    const superAdmin = makePrincipal(["SUPER_ADMIN"], { email: "staff@cargokingexp.co.ke" });
    expect(canUseCustoms(updates)).toBe(false);
    expect(officeLinks(updates).some((link) => link.href === "/customs")).toBe(false);
    expect(canUseCustoms(customs)).toBe(true);
    expect(officeLinks(customs).find((link) => link.href === "/customs")?.heading).toBe("Customs Desk");
    expect(canUseCustoms(admin)).toBe(true);
    expect(canUseCustoms(superAdmin)).toBe(true);
    expect(officeLinks(updates).map((link) => link.label)).toEqual(["Dashboard", "Updates", "Field Loading"]);
  });
});

describe("duty engine", () => {
  it("shares freight by gross weight and keeps a typed comma amount", () => {
    const result = calcDuty(PARAMS, LINES);
    const totalGw = LINES.reduce((sum, line) => sum + line.gw, 0);
    expect(Math.abs(result.lines.reduce((sum, line) => sum + line.freight, 0) - 3000)).toBeLessThan(1e-6);
    result.lines.forEach((line, index) => {
      expect(Math.abs(line.freight - (LINES[index].gw / totalGw) * 3000)).toBeLessThan(1e-9);
      expect(Math.abs(line.cvUsd - (LINES[index].fob + line.freight))).toBeLessThan(1e-6);
    });
    const typed = calcDuty({ ...PARAMS, freight: 3000 }, [{ gw: "2,602", fob: "1,400", duty: 0 }]);
    expect(Math.abs(typed.lines[0].freight - 3000)).toBeLessThan(1e-9);
    expect(Math.abs(typed.lines[0].cvUsd - 4400)).toBeLessThan(1e-9);
  });

  it("charges import duty only after the duty percent is set, taking the higher of specific and ad valorem", () => {
    const before = calcDuty(PARAMS, LINES).lines[0];
    const after = calcDuty(PARAMS, [{ ...LINES[0], duty: 0.35 }, LINES[1], LINES[2]]).lines[0];
    expect(before.adval).toBe(0);
    expect(before.duty).toBe(0);
    expect(Math.abs(after.adval - 0.35 * after.cvKes)).toBeLessThan(1e-6);
    expect(after.duty).toBe(Math.max(after.specKes, after.adval));
    expect(after.duty).toBeGreaterThan(0);
  });

  it("keeps specific excise on weight by default and multiplies by quantity when UNIT is selected", () => {
    const glass = { desc: "GLASS", qty: 200, gw: 5000, fob: 1000, duty: 0.25, excAmt: 500 };
    const weight = calcDuty(PARAMS, [glass]).lines[0];
    const blank = calcDuty(PARAMS, [{ ...glass, basis: "" }]).lines[0];
    const kg = calcDuty(PARAMS, [{ ...glass, basis: "kg" }]).lines[0];
    const unit = calcDuty(PARAMS, [{ ...glass, basis: "UNIT" }]).lines[0];
    const unitLower = calcDuty(PARAMS, [{ ...glass, basis: "unit", exc_amt: 500, excAmt: undefined }]).lines[0];
    expect(weight.excise).toBe(500 * 5000);
    expect(blank.excise).toBe(weight.excise);
    expect(kg.excise).toBe(weight.excise);
    expect(unit.excise).toBe(500 * 200);
    expect(unitLower.excise).toBe(100000);
    expect(unit.excise).not.toBe(500 * 5000);
    const heavier = calcDuty(PARAMS, [{ ...glass, basis: "UNIT", gw: 9000 }]).lines[0];
    expect(heavier.excise).toBe(100000);
    expect(unit.vat).toBeCloseTo(0.16 * (unit.cvKes + unit.duty + unit.excise), 6);
    expect(unit.total).toBeCloseTo(unit.duty + unit.excise + unit.vat + unit.idf + unit.mss + unit.eip, 6);
    expect(unit.vat).toBeGreaterThan(calcDuty(PARAMS, [{ ...glass, basis: "UNIT", excAmt: 0 }]).lines[0].vat);
    expect(unit.total).toBeLessThan(weight.total);
    const python = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, "vendor/dutycalc/app")
from dutycalc.engine import calc
line = {"qty": 200, "gw": 5000, "fob": 1000, "duty": 0.25, "exc_amt": 500}
params = {"fx": 129.39, "freight": 3000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}
weight = calc(params, [dict(line)])["lines"][0]
unit = calc(params, [dict(line, basis="UNIT")])["lines"][0]
print(json.dumps({"weight": weight["excise"], "unit": unit["excise"], "vat": unit["vat"], "total": unit["total"], "cv": unit["cv_kes"], "duty": unit["duty"]}))
`], { encoding: "utf8" }).trim());
    expect(python.weight).toBe(500 * 5000);
    expect(python.unit).toBe(100000);
    expect(python.vat).toBeCloseTo(0.16 * (python.cv + python.duty + python.unit), 6);
    expect(python.total).toBeCloseTo(unit.total, 6);
  });

  it("under UNIT, charges the higher of quantity excise and ad valorem excise", () => {
    const glass = { desc: "GLASS", qty: 200, gw: 5000, fob: 1000, duty: 0.25, excAmt: 500, basis: "UNIT" };
    const specificWins = calcDuty(PARAMS, [{ ...glass, excRate: 0.05 }]).lines[0];
    const adValoremWins = calcDuty(PARAMS, [{ ...glass, excRate: 0.35 }]).lines[0];
    const specific = 500 * 200;
    const lowAdValorem = 0.05 * (specificWins.cvKes + specificWins.duty);
    const highAdValorem = 0.35 * (adValoremWins.cvKes + adValoremWins.duty);
    expect(specific).toBeGreaterThan(lowAdValorem);
    expect(specificWins.excise).toBe(specific);
    expect(highAdValorem).toBeGreaterThan(specific);
    expect(adValoremWins.excise).toBeCloseTo(highAdValorem, 6);
    expect(adValoremWins.vat).toBeCloseTo(0.16 * (adValoremWins.cvKes + adValoremWins.duty + adValoremWins.excise), 6);
    expect(adValoremWins.total).toBeCloseTo(adValoremWins.duty + adValoremWins.excise + adValoremWins.vat + adValoremWins.idf + adValoremWins.mss + adValoremWins.eip, 6);
    const python = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, "vendor/dutycalc/app")
from dutycalc.engine import calc
line = {"qty": 200, "gw": 5000, "fob": 1000, "duty": 0.25, "exc_amt": 500, "basis": "UNIT"}
params = {"fx": 129.39, "freight": 3000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}
low = calc(params, [dict(line, exc_rate=0.05)])["lines"][0]
high = calc(params, [dict(line, exc_rate=0.35)])["lines"][0]
print(json.dumps({"low": low["excise"], "high": high["excise"], "high_adval": 0.35 * (high["cv_kes"] + high["duty"]), "vat": high["vat"], "total": high["total"]}))
`], { encoding: "utf8" }).trim());
    expect(python.low).toBe(100000);
    expect(python.high).toBeCloseTo(python.high_adval, 6);
    expect(python.high).toBeGreaterThan(100000);
    expect(python.vat).toBeCloseTo(adValoremWins.vat, 6);
    expect(python.total).toBeCloseTo(adValoremWins.total, 6);
  });

  it("flags a freight mismatch and does not change the typed freight", () => {
    expect(parseContainers("2x40")).toEqual([[2, "40"]]);
    expect(expectedFreight([[1, "40"], [1, "20"]])).toBe(5000);
    const warning = freightWarning("2x40", 4500);
    expect(warning).toMatch(/expects USD 6,000/);
    expect(warning).toMatch(/4,500/);
    expect(freightWarning("1x40", 3000)).toBeNull();
    expect(freightWarning("1x40", null)).toMatch(/Enter the freight/);
  });
});

describe("customs HS rules", () => {
  it("uses the furniture, prefab, flange and section rates from Customs Desk", () => {
    expect(hsAdvice({ desc: "Office chair", hs: "94017900" }).some((note) => note.duty === 0.45 && note.excRate === 0.3)).toBe(true);
    expect(lookupCurrentRate("94036000")?.excRate).toBe(0.3);
    expect(icmsCode("73079100")).toBe("7307910000");
    expect(hsAdvice({ desc: "Prefab building", hs: "94060090" }).some((note) => note.level === "error")).toBe(true);
    expect(hsAdvice({ desc: "Steel modular unit", hs: "" }).some((note) => note.hs === "9406209000" && note.spec === 350)).toBe(true);
    expect(hsAdvice({ desc: "Steel flanges", hs: "" }).some((note) => note.hs === "73079100" && note.duty === 0.25)).toBe(true);
    expect(hsAdvice({ desc: "Stainless flange", hs: "" }).some((note) => note.hs === "73072100")).toBe(true);
    expect(hsAdvice({ desc: "Rebar coupler", hs: "" }).some((note) => note.text.includes("7307.92"))).toBe(true);
    expect(hsAdvice({ desc: "H beam", hs: "72163300" }).some((note) => note.level === "error" && note.text.includes("height"))).toBe(true);
    expect(hsAdvice({ desc: "H beam", hs: "72163300", heightMm: 300 }).some((note) => note.duty === 0)).toBe(true);
    expect(hsAdvice({ desc: "I beam", hs: "72163200", heightMm: 200 }).some((note) => note.duty === 0.35 && note.spec === 350)).toBe(true);
    expect(looseDutyPreset("used-machinery")).toMatchObject({ duty: 0, spec: 829 });
    expect(looseDutyPreset("hrc").duty).toBe(0);
    expect(looseDutyPreset("galvanised")).toMatchObject({ duty: 0.35, spec: 300 });
    expect(looseDutyPreset("billets").duty).toBeNull();
  });
});

describe("loose cargo", () => {
  it("charges wharfage at 8.3 and shore handling at 9, plus VAT, and shipping at USD 150", () => {
    const result = calcLoose({ fx: 129, lines: [{ desc: "Coils", type: "Loose Package", units: 10, gw: 25000, cbm: 18 }] });
    expect(result.lines[0].chargeable).toBe(25);
    const wharfage = result.summary.find((row) => row.key === "wharfage");
    const shore = result.summary.find((row) => row.key === "shore");
    const shipping = result.summary.find((row) => row.key === "shipping");
    const urgency = result.summary.find((row) => row.key === "agencyLoose");
    expect(wharfage && Math.abs(wharfage.usd - 207.5)).toBeLessThan(0.01);
    expect(shore && Math.abs(shore.usd - 225)).toBeLessThan(0.01);
    expect(wharfage?.vat).toBe(true);
    expect(shore?.vat).toBe(true);
    expect(shipping?.usd).toBe(150);
    expect(shipping?.vat).toBe(false);
    expect(urgency?.kes).toBe(8750);
    expect(Math.abs(result.grandKes - 92819.3)).toBeLessThan(0.01);
  });

  it("charges machinery urgency at KES 30,000 a unit", () => {
    const result = calcLoose({ fx: 130, lines: [{ desc: "Excavator", type: "Machinery", units: 2, gw: 30000, cbm: 10, l: 10, w: 3, h: 3 }] });
    expect(result.summary.find((row) => row.key === "agencyMach")?.kes).toBe(60000);
  });
});

describe("packing list and IDF", () => {
  it("fills description, HS, quantity, weight, volume and FOB from a sheet", () => {
    const lines = linesFromSheet([
      ["Description", "HS code", "Qty", "Gross weight", "CBM", "FOB USD"],
      ["Steel plate", "72085100", "3", "12000", "8", "4500"],
    ]);
    expect(lines[0]).toMatchObject({ desc: "Steel plate", hs: "72085100", qty: 3, gw: 12000, cbm: 8, fob: 4500 });
  });

  it("reads IDF items and leaves freight for staff to type", () => {
    const parsed = parseIdfText("IMPORT DECLARATION FORM C.61\nExchange Rate 129.50\nNo 26MBAIM1234567\nCN 72085100 12000 3 KGS 4500\n");
    expect(parsed?.fx).toBe(129.5);
    expect(parsed?.lines[0]).toMatchObject({ hs: "72085100", gw: 12000, fob: 4500 });
    expect(JSON.stringify(parsed)).not.toMatch(/freight/i);
  });
});

describe("cross check", () => {
  it("flags a wrong duty rate and shows a corrected total without changing the sheet line", () => {
    const sheet = [{ desc: "Furniture", hs: "94036000", gw: 1000, fob: 1000, duty: 0.1, spec: 0 }];
    const result = crossCheckLines({ fx: 130, freight: 3000, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 }, sheet);
    expect(result.lines[0].wrong).toBe(true);
    expect(result.lines[0].sheetDuty).toBe(0.1);
    expect(result.lines[0].correctDuty).toBe(0.45);
    expect(sheet[0].duty).toBe(0.1);
    expect(result.correctedTotal).not.toBe(result.sheetTotal);
    expect(result.lines[0].note).toMatch(/red|45%/);
  });
});
