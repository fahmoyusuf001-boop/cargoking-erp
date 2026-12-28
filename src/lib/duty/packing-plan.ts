/** Per-line KRA tax breakdown for the ACD packing-list planner. Taxes always come from calcDuty. */

import { suggestedRate } from "./crosscheck";
import { calcDuty, DEFAULT_DUTY_PARAMS, dutyNum, type DutyInputLine, type DutyParams } from "./engine";

export type PackingPlanInput = {
  desc?: string;
  hs?: string;
  qty?: number | string | null;
  gw?: number | string | null;
  cbm?: number | string | null;
  fob?: number | string | null;
  duty?: number | string | null;
  spec?: number | string | null;
  excRate?: number | string | null;
  excAmt?: number | string | null;
  basis?: string | null;
};

export type PackingPlanLine = {
  index: number;
  desc: string;
  hs: string;
  qty: number;
  gw: number;
  cbm: number;
  fob: number;
  dutyRate: number;
  spec: number;
  excRate: number;
  importDuty: number;
  excise: number;
  vat: number;
  idf: number;
  rdl: number;
  idfRdl: number;
  mss: number;
  total: number;
  taxPerCbm: number | null;
  taxPerKg: number | null;
  rateNote: string;
};

export type PackingPlanTotals = {
  items: number;
  cbm: number;
  gw: number;
  fob: number;
  importDuty: number;
  excise: number;
  vat: number;
  idf: number;
  rdl: number;
  total: number;
};

const MACHINE = /\b(machines?|machinery|equipment|lathes?|compressors?|generators?|pumps?|motors?|excavators?|cranes?)\b/i;

function splitIdfRdl(idfRdl: number, idfRate: number) {
  if (!(idfRdl > 0) || !(idfRate > 0)) return { idf: 0, rdl: 0 };
  const idfShare = Math.min(idfRate, 0.025) / idfRate;
  const idf = idfRdl * idfShare;
  return { idf, rdl: idfRdl - idf };
}

export function ratePackingLine(line: PackingPlanInput) {
  const desc = String(line.desc || "").trim();
  const hs = String(line.hs || "").replace(/\D/g, "");
  const packedDuty = dutyNum(line.duty) > 1 ? dutyNum(line.duty) / 100 : dutyNum(line.duty);
  const suggested = suggestedRate({ desc, hs, gw: dutyNum(line.gw), fob: dutyNum(line.fob), duty: packedDuty });
  let dutyRate = suggested.duty;
  if (dutyRate == null && packedDuty > 0) dutyRate = packedDuty;
  if (dutyRate == null && (MACHINE.test(desc) || hs.startsWith("84") || hs.startsWith("85"))) dutyRate = 0;
  if (dutyRate == null) dutyRate = 0.25;
  return {
    desc,
    hs,
    qty: dutyNum(line.qty),
    gw: dutyNum(line.gw),
    cbm: dutyNum(line.cbm),
    fob: dutyNum(line.fob),
    duty: dutyRate,
    spec: suggested.spec ?? dutyNum(line.spec),
    excRate: suggested.excRate ?? dutyNum(line.excRate),
    excAmt: dutyNum(line.excAmt),
    basis: line.basis || "kg",
    rateNote: suggested.note || "",
  };
}

function dutyLines(lines: ReturnType<typeof ratePackingLine>[]): DutyInputLine[] {
  return lines.map((line) => ({
    qty: line.qty,
    gw: line.gw,
    cbm: line.cbm,
    fob: line.fob,
    duty: line.duty,
    spec: line.spec,
    excRate: line.excRate,
    excAmt: line.excAmt,
    basis: line.basis,
  }));
}

function totalsOf(items: number, calc: ReturnType<typeof calcDuty>, idfRate: number): PackingPlanTotals {
  const split = splitIdfRdl(calc.totals.idf, idfRate);
  return {
    items,
    cbm: calc.totals.cbm,
    gw: calc.totals.gw,
    fob: calc.totals.fob,
    importDuty: calc.totals.duty,
    excise: calc.totals.excise,
    vat: calc.totals.vat,
    idf: split.idf,
    rdl: split.rdl,
    total: calc.totals.total,
  };
}

export function calculatePackingPlan(params: Partial<DutyParams> | null | undefined, rawLines: PackingPlanInput[], included?: boolean[]) {
  const p = { ...DEFAULT_DUTY_PARAMS, ...Object.fromEntries(Object.entries(params || {}).filter(([, value]) => value != null)) } as DutyParams;
  const rated = rawLines.map(ratePackingLine);
  const fullCalc = calcDuty(p, dutyLines(rated));
  const flags = rated.map((_, index) => (included ? Boolean(included[index]) : true));
  const selectedRated = rated.filter((_, index) => flags[index]);
  const selectedCalc = calcDuty(p, dutyLines(selectedRated));
  const lines: PackingPlanLine[] = rated.map((line, index) => {
    const tax = fullCalc.lines[index];
    const split = splitIdfRdl(tax.idf, dutyNum(p.idf));
    return {
      index,
      desc: line.desc,
      hs: line.hs,
      qty: line.qty,
      gw: line.gw,
      cbm: line.cbm,
      fob: line.fob,
      dutyRate: line.duty,
      spec: line.spec,
      excRate: line.excRate,
      importDuty: tax.duty,
      excise: tax.excise,
      vat: tax.vat,
      idf: split.idf,
      rdl: split.rdl,
      idfRdl: tax.idf,
      mss: tax.mss,
      total: tax.total,
      taxPerCbm: line.cbm > 0 ? tax.total / line.cbm : null,
      taxPerKg: line.gw > 0 ? tax.total / line.gw : null,
      rateNote: line.rateNote,
    };
  });
  const full = totalsOf(rated.length, fullCalc, dutyNum(p.idf));
  const selected = totalsOf(selectedRated.length, selectedCalc, dutyNum(p.idf));
  const savedKes = full.total - selected.total;
  return {
    params: fullCalc.params,
    lines,
    included: flags,
    full,
    selected,
    savedKes,
    savedPct: full.total > 0 ? (savedKes / full.total) * 100 : 0,
    kept: flags.filter(Boolean).length,
    leftOut: flags.filter((flag) => !flag).length,
  };
}
