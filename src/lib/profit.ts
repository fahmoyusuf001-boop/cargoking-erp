import { nairobiToday } from "@/lib/dates";

export const PROFIT_PRIVATE = "PRIVATE – Super Admin";
export const ENTRY_DENIED = "You do not have access to this module";

export type ProfitCurrency = "USD" | "KSH";

export type ProfitChargeLine = {
  label: string;
  currency: ProfitCurrency;
  original: number;
  rate: number;
  ksh: number;
};

export type ProfitBill = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  containers: string;
  date: string | null;
  lines: ProfitChargeLine[];
  costKsh: number;
  chargedKsh: number | null;
  chargedSource: "invoice" | "entered" | "none";
  invoiceRef: string;
  hasInvoiceFile: boolean;
  profitKsh: number | null;
  margin: number | null;
  notBilled: boolean;
};

export type ProfitClientTotal = {
  client: string;
  files: number;
  costKsh: number;
  chargedKsh: number;
  unbilled: number;
  profitKsh: number;
};

export function profitPeriod(input: { month?: string | null; from?: string | null; to?: string | null; today?: string }): { from: string; to: string; label: string } {
  const today = input.today || nairobiToday();
  const from = input.from?.slice(0, 10) || "";
  const to = input.to?.slice(0, 10) || "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { from, to, label: `${from} to ${to}` };
  }
  const month = input.month && /^\d{4}-\d{2}$/.test(input.month) ? input.month : today.slice(0, 7);
  const [year, mon] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}`, label: month };
}

export function inProfitPeriod(date: string | null | undefined, from: string, to: string): boolean {
  const day = (date || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return day >= from && day <= to;
}

export function toProfitKsh(amount: number, currency: ProfitCurrency, rate: number): number {
  const value = currency === "USD" ? amount * (rate > 0 ? rate : 0) : amount;
  return Math.round(value * 100) / 100;
}

export function profitLine(label: string, currency: ProfitCurrency, amount: number, rate: number): ProfitChargeLine | null {
  if (!amount) return null;
  return {
    label,
    currency,
    original: amount,
    rate: currency === "USD" ? rate : 1,
    ksh: toProfitKsh(amount, currency, rate),
  };
}

export function profitOutcome(costKsh: number, chargedKsh: number | null): { profitKsh: number | null; margin: number | null; notBilled: boolean } {
  const cost = Math.round(costKsh * 100) / 100;
  if (chargedKsh == null) return { profitKsh: null, margin: null, notBilled: cost > 0 };
  const charged = Math.round(chargedKsh * 100) / 100;
  const profitKsh = Math.round((charged - cost) * 100) / 100;
  const margin = charged !== 0 ? Math.round((profitKsh / charged) * 1000) / 10 : null;
  return { profitKsh, margin, notBilled: false };
}

export function profitTotals(rows: ProfitBill[]): ProfitClientTotal[] {
  const groups = new Map<string, ProfitClientTotal>();
  for (const row of rows) {
    const current = groups.get(row.client) || { client: row.client, files: 0, costKsh: 0, chargedKsh: 0, unbilled: 0, profitKsh: 0 };
    current.files += 1;
    current.costKsh = Math.round((current.costKsh + row.costKsh) * 100) / 100;
    if (row.chargedKsh == null) current.unbilled += 1;
    else {
      current.chargedKsh = Math.round((current.chargedKsh + row.chargedKsh) * 100) / 100;
      current.profitKsh = Math.round((current.profitKsh + (row.profitKsh || 0)) * 100) / 100;
    }
    groups.set(row.client, current);
  }
  return [...groups.values()].sort((a, b) => a.client.localeCompare(b.client));
}
