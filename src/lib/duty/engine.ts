/** Mirrors AYG-Duty-Calculator-Template.xlsx. Freight is shared by gross weight. Specific duty applies only when Duty % is above 0. */

export type DutyParams = {
  fx: number;
  freight: number;
  vat: number;
  idf: number;
  globalSpec: number;
  mss: number;
  currency?: string;
  fxUsd?: number;
  fx_usd?: number;
  sourcePerUsd?: number;
  source_per_usd?: number;
};

export type DutyInputLine = {
  qty?: number | string | null;
  gw?: number | string | null;
  cbm?: number | string | null;
  fob?: number | string | null;
  fobMode?: string | null;
  fobRate?: number | string | null;
  duty?: number | string | null;
  spec?: number | string | null;
  excRate?: number | string | null;
  exc_rate?: number | string | null;
  excAmt?: number | string | null;
  exc_amt?: number | string | null;
  basis?: string | null;
  eip?: number | string | null;
};

/** UNIT / unit means specific excise is rate × quantity. Anything else, including a blank basis, stays weight (kg). */
export function exciseBasisIsUnit(basis: unknown): boolean {
  return String(basis || "kg").trim().toLowerCase() === "unit";
}

export type DutyResultLine = {
  fob: number;
  freight: number;
  cvUsd: number;
  cvKes: number;
  tonnes: number;
  specKes: number;
  adval: number;
  duty: number;
  excise: number;
  vat: number;
  idf: number;
  mss: number;
  eip: number;
  total: number;
};

export const DEFAULT_DUTY_PARAMS: DutyParams = { fx: 130, freight: 0, vat: 0.16, idf: 0.045, globalSpec: 0, mss: 1.5 };

export function dutyNum(value: unknown): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value).replace(/,/g, "").replace("%", "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function calcDuty(params: Partial<DutyParams> | null | undefined, lines: DutyInputLine[]) {
  const p = { ...DEFAULT_DUTY_PARAMS, ...Object.fromEntries(Object.entries(params || {}).filter(([, value]) => value != null)) } as DutyParams;
  const fx = dutyNum(p.fx);
  const freight = dutyNum(p.freight);
  const vatRate = dutyNum(p.vat);
  const idfRate = dutyNum(p.idf);
  const globalSpec = dutyNum(p.globalSpec);
  const mss = dutyNum(p.mss);
  const currency = String(p.currency || "USD").toUpperCase();
  const fxUsd = dutyNum(p.fxUsd ?? p.fx_usd) || (currency === "USD" ? fx : 0);
  const sourcePerUsd = dutyNum(p.sourcePerUsd ?? p.source_per_usd) || (currency === "USD" ? 1 : 0);
  const usdFx = currency === "USD" ? fx : (fxUsd || fx);
  const totalGw = lines.reduce((sum, line) => sum + (dutyNum(line.gw) > 0 ? dutyNum(line.gw) : 0), 0);
  const out: DutyResultLine[] = [];
  const totals = { qty: 0, gw: 0, cbm: 0, fob: 0, freight: 0, cvUsd: 0, cvKes: 0, tonnes: 0, specKes: 0, adval: 0, duty: 0, excise: 0, vat: 0, idf: 0, mss: 0, eip: 0, total: 0 };
  for (const line of lines) {
    const qty = dutyNum(line.qty);
    const gw = dutyNum(line.gw);
    const cbm = dutyNum(line.cbm);
    const mode = line.fobMode || "manual";
    const rate = dutyNum(line.fobRate);
    const fob = mode === "perkg" ? rate * gw : mode === "perunit" ? rate * qty : dutyNum(line.fob);
    const dutyPct = dutyNum(line.duty);
    const spec = dutyNum(line.spec);
    const excRate = dutyNum(line.excRate ?? line.exc_rate);
    const excAmt = dutyNum(line.excAmt ?? line.exc_amt);
    const unitBasis = exciseBasisIsUnit(line.basis);
    const eipRate = dutyNum(line.eip);
    const share = gw === 0 || totalGw === 0 ? 0 : (gw / totalGw) * freight;
    const fobUsd = currency === "USD" ? fob : (sourcePerUsd > 0 ? fob / sourcePerUsd : (usdFx > 0 ? (fob * fx) / usdFx : 0));
    const cvUsd = fob === 0 ? 0 : fobUsd + share;
    const cvKes = fob === 0 ? 0 : (currency === "USD" ? cvUsd * fx : fob * fx + share * usdFx);
    const tonnes = gw === 0 ? 0 : gw / 1000;
    const specKes = dutyPct === 0 ? 0 : (spec === 0 ? globalSpec : spec) * tonnes * usdFx;
    const adval = cvKes === 0 ? 0 : dutyPct * cvKes;
    const duty = dutyPct === 0 ? 0 : Math.max(specKes, adval);
    const specificExcise = excAmt > 0 ? (unitBasis ? excAmt * qty : excAmt * gw) : 0;
    const adValoremExcise = excRate * (cvKes + duty);
    const excise = cvKes === 0 ? 0 : Math.max(adValoremExcise, specificExcise);
    const vat = cvKes === 0 ? 0 : vatRate * (cvKes + duty + excise);
    const idf = cvKes === 0 ? 0 : idfRate * cvKes;
    const mssKes = gw === 0 ? 0 : mss * usdFx * tonnes;
    const eip = eipRate * cvKes;
    const total = duty + excise + vat + idf + mssKes + eip;
    const row = { fob, freight: share, cvUsd, cvKes, tonnes, specKes, adval, duty, excise, vat, idf, mss: mssKes, eip, total };
    out.push(row);
    totals.qty += qty;
    totals.gw += gw;
    totals.cbm += cbm;
    for (const key of ["fob", "freight", "cvUsd", "cvKes", "tonnes", "specKes", "adval", "duty", "excise", "vat", "idf", "mss", "eip", "total"] as const) totals[key] += row[key];
  }
  return { params: { fx, freight, vat: vatRate, idf: idfRate, globalSpec, mss, currency, fxUsd: usdFx, sourcePerUsd }, lines: out, totals };
}
