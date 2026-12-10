import { calcDuty, type DutyParams } from "./engine";
import { hsAdvice } from "./hs";
import { lookupCurrentRate } from "./rates";

export type SheetLine = { desc: string; hs: string; gw: number; fob: number; qty?: number; cbm?: number; duty: number; spec?: number; excRate?: number; heightMm?: number | null };

export function suggestedRate(line: SheetLine) {
  const advice = hsAdvice({ desc: line.desc, hs: line.hs, heightMm: line.heightMm });
  const current = lookupCurrentRate(line.hs);
  const fromAdvice = [...advice].reverse().find((note) => note.duty != null);
  return {
    duty: fromAdvice?.duty ?? current?.duty ?? null,
    spec: fromAdvice?.spec ?? current?.spec ?? null,
    excRate: fromAdvice?.excRate ?? current?.excRate ?? null,
    vat: fromAdvice?.vat ?? current?.vat ?? null,
    note: fromAdvice?.text || current?.note || current?.desc || "",
  };
}

/** Recalculate against the tariff. The uploaded line objects are not changed. */
export function crossCheckLines(params: DutyParams, lines: SheetLine[]) {
  const checked = lines.map((line) => {
    const rate = suggestedRate(line);
    const correctDuty = rate.duty == null ? line.duty : rate.duty;
    const correctSpec = rate.spec == null ? line.spec || 0 : rate.spec;
    const correctExc = rate.excRate == null ? line.excRate || 0 : rate.excRate;
    const wrong = rate.duty != null && Math.abs(correctDuty - line.duty) > 0.0001;
    return { ...line, sheetDuty: line.duty, correctDuty, correctSpec, correctExc, wrong, note: wrong ? `Wrong rate, shown in red. ${rate.note}` : rate.note };
  });
  const sheet = calcDuty(params, lines);
  const corrected = calcDuty(params, checked.map((line) => ({ ...line, duty: line.correctDuty, spec: line.correctSpec, excRate: line.correctExc })));
  return { lines: checked, sheetTotal: Math.round(sheet.totals.total * 100) / 100, correctedTotal: Math.round(corrected.totals.total * 100) / 100 };
}
