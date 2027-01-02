import { isSummaryFooterRow } from "./summary-row";

/** Read a packing-list sheet. The first row that names a description and a weight is the header. */


export type PackedLine = { desc: string; hs: string; qty: number; gw: number; cbm: number; fob: number; duty: number };

function cell(value: unknown) {
  return String(value ?? "").trim();
}

function num(value: unknown) {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function column(headers: string[], names: string[]) {
  return headers.findIndex((header) => names.some((name) => header.includes(name)));
}

export function linesFromSheet(rows: unknown[][]): PackedLine[] {
  const headerAt = rows.findIndex((row) => {
    const headers = row.map((item) => cell(item).toLowerCase());
    return column(headers, ["description", "goods", "commodity"]) >= 0 && column(headers, ["gross", "weight", "gw", "kgs"]) >= 0;
  });
  if (headerAt < 0) return [];
  const headers = rows[headerAt].map((item) => cell(item).toLowerCase());
  const desc = column(headers, ["description", "goods", "commodity"]);
  const hs = column(headers, ["hs", "h.s", "tariff"]);
  const qty = column(headers, ["qty", "quantity", "pcs"]);
  const gw = column(headers, ["gross", "weight", "gw", "kgs"]);
  const cbm = column(headers, ["cbm", "volume", "vol"]);
  const fob = column(headers, ["fob", "amount", "value", "usd"]);
  const duty = column(headers, ["duty %", "duty", "id %"]);
  return rows.slice(headerAt + 1).map((row) => {
    const rawDuty = duty >= 0 ? num(row[duty]) : 0;
    return {
      desc: cell(row[desc]),
      hs: hs >= 0 ? cell(row[hs]).replace(/\D/g, "") : "",
      qty: qty >= 0 ? num(row[qty]) : 0,
      gw: num(row[gw]),
      cbm: cbm >= 0 ? num(row[cbm]) : 0,
      fob: fob >= 0 ? num(row[fob]) : 0,
      duty: rawDuty > 1 ? rawDuty / 100 : rawDuty,
    };
  }).filter((line) => (line.desc || line.gw || line.fob) && !isSummaryFooterRow(line.desc, line.hs));
}
