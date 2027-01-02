import { roundMoney, type CurrencyCode } from "./money";

export const CHART = [
  { code: "1000", name: "Bank — KES", type: "ASSET" },
  { code: "1010", name: "Bank — USD", type: "ASSET" },
  { code: "1020", name: "M-Pesa", type: "ASSET" },
  { code: "1100", name: "Client receivables", type: "ASSET" },
  { code: "1200", name: "Guarantees lodged", type: "ASSET" },
  { code: "1300", name: "Client disbursements", type: "ASSET" },
  { code: "2000", name: "Client deposits held", type: "LIABILITY" },
  { code: "2100", name: "Supplier payables", type: "LIABILITY" },
  { code: "2200", name: "VAT payable", type: "LIABILITY" },
  { code: "3000", name: "Owner equity", type: "EQUITY" },
  { code: "4000", name: "Agency income", type: "INCOME" },
  { code: "4010", name: "Transport income", type: "INCOME" },
  { code: "4020", name: "Recharged facilitation", type: "INCOME" },
  { code: "5000", name: "Trip costs", type: "EXPENSE" },
  { code: "5100", name: "Facilitation absorbed", type: "EXPENSE" },
] as const;

export type AccountCode = (typeof CHART)[number]["code"];
export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";

export type DraftLine = { account: AccountCode; debit: number; credit: number };

export type DraftEntry = {
  currency: CurrencyCode;
  fxRate: number;
  lines: DraftLine[];
};

export function cashAccount(method: string, currency: CurrencyCode): AccountCode {
  if (method.toUpperCase() === "MPESA") return "1020";
  return currency === "USD" ? "1010" : "1000";
}

export function linesBalance(lines: { debit: number; credit: number }[]): boolean {
  const debit = roundMoney(lines.reduce((sum, line) => sum + line.debit, 0));
  const credit = roundMoney(lines.reduce((sum, line) => sum + line.credit, 0));
  return debit === credit;
}

export function depositReceived(amount: number, method: string, currency: CurrencyCode): DraftLine[] {
  return [
    { account: cashAccount(method, currency), debit: roundMoney(amount), credit: 0 },
    { account: "2000", debit: 0, credit: roundMoney(amount) },
  ];
}

export function disbursementPaid(amount: number, method: string, currency: CurrencyCode): DraftLine[] {
  return [
    { account: "1300", debit: roundMoney(amount), credit: 0 },
    { account: cashAccount(method, currency), debit: 0, credit: roundMoney(amount) },
  ];
}

export function tripCostPaid(amount: number, method: string, currency: CurrencyCode): DraftLine[] {
  return [
    { account: "5000", debit: roundMoney(amount), credit: 0 },
    { account: cashAccount(method, currency), debit: 0, credit: roundMoney(amount) },
  ];
}

export function facilitationPaid(amount: number, method: string, currency: CurrencyCode, billed: boolean): DraftLine[] {
  return [
    { account: billed ? "5100" : "5100", debit: roundMoney(amount), credit: 0 },
    { account: cashAccount(method, currency), debit: 0, credit: roundMoney(amount) },
  ];
}

export function invoiceIssued(input: { disbursements: number; agency: number; transport: number; facilitationRecharge: number; vat: number }): DraftLine[] {
  const disbursements = roundMoney(input.disbursements);
  const agency = roundMoney(input.agency);
  const transport = roundMoney(input.transport);
  const facilitationRecharge = roundMoney(input.facilitationRecharge);
  const vat = roundMoney(input.vat);
  const total = roundMoney(disbursements + agency + transport + facilitationRecharge + vat);
  const lines: DraftLine[] = [{ account: "1100", debit: total, credit: 0 }];
  if (disbursements) lines.push({ account: "1300", debit: 0, credit: disbursements });
  if (agency) lines.push({ account: "4000", debit: 0, credit: agency });
  if (transport) lines.push({ account: "4010", debit: 0, credit: transport });
  if (facilitationRecharge) lines.push({ account: "4020", debit: 0, credit: facilitationRecharge });
  if (vat) lines.push({ account: "2200", debit: 0, credit: vat });
  return lines;
}

export function applyDeposit(amount: number): DraftLine[] {
  return [
    { account: "2000", debit: roundMoney(amount), credit: 0 },
    { account: "1100", debit: 0, credit: roundMoney(amount) },
  ];
}

export function clientReceipt(amount: number, method: string, currency: CurrencyCode): DraftLine[] {
  return [
    { account: cashAccount(method, currency), debit: roundMoney(amount), credit: 0 },
    { account: "1100", debit: 0, credit: roundMoney(amount) },
  ];
}

export function openingBalance(amount: number, currency: CurrencyCode): DraftLine[] {
  return [
    { account: cashAccount("BANK", currency), debit: roundMoney(amount), credit: 0 },
    { account: "3000", debit: 0, credit: roundMoney(amount) },
  ];
}

export type ReportAccount = { code: string; name: string; type: AccountType };

export type ReportLine = {
  code: string;
  name: string;
  type: AccountType;
  debitKes: number;
  creditKes: number;
  debitUsd: number;
  creditUsd: number;
};

export function buildReports(entries: DraftEntry[], chart: ReportAccount[] = CHART.map((row) => ({ ...row }))) {
  const byCode = new Map<string, ReportLine>();
  for (const account of chart) {
    byCode.set(account.code, {
      code: account.code,
      name: account.name,
      type: account.type,
      debitKes: 0,
      creditKes: 0,
      debitUsd: 0,
      creditUsd: 0,
    });
  }
  for (const entry of entries) {
    const rate = entry.currency === "USD" ? entry.fxRate : 1;
    for (const line of entry.lines) {
      const row = byCode.get(line.account);
      if (!row) continue;
      row.debitKes = roundMoney(row.debitKes + line.debit * rate);
      row.creditKes = roundMoney(row.creditKes + line.credit * rate);
      if (entry.currency === "USD") {
        row.debitUsd = roundMoney(row.debitUsd + line.debit);
        row.creditUsd = roundMoney(row.creditUsd + line.credit);
      }
    }
  }
  const lines = [...byCode.values()];
  const trialDebit = roundMoney(lines.reduce((sum, row) => sum + row.debitKes, 0));
  const trialCredit = roundMoney(lines.reduce((sum, row) => sum + row.creditKes, 0));

  const signed = (row: ReportLine) => {
    if (row.type === "ASSET" || row.type === "EXPENSE") return roundMoney(row.debitKes - row.creditKes);
    return roundMoney(row.creditKes - row.debitKes);
  };

  const income = lines.filter((row) => row.type === "INCOME" && signed(row) !== 0).map((row) => ({ name: row.name, code: row.code, amount: signed(row) }));
  const expenses = lines.filter((row) => row.type === "EXPENSE" && signed(row) !== 0).map((row) => ({ name: row.name, code: row.code, amount: signed(row) }));
  const incomeTotal = roundMoney(income.reduce((sum, row) => sum + row.amount, 0));
  const expenseTotal = roundMoney(expenses.reduce((sum, row) => sum + row.amount, 0));
  const net = roundMoney(incomeTotal - expenseTotal);

  const side = (type: AccountType) =>
    lines.filter((row) => row.type === type && signed(row) !== 0).map((row) => ({ name: row.name, code: row.code, amount: signed(row) }));
  const assets = side("ASSET");
  const liabilities = side("LIABILITY");
  const equity = side("EQUITY");
  const assetsTotal = roundMoney(assets.reduce((sum, row) => sum + row.amount, 0));
  const liabilitiesTotal = roundMoney(liabilities.reduce((sum, row) => sum + row.amount, 0));
  const equityTotal = roundMoney(equity.reduce((sum, row) => sum + row.amount, 0) + net);
  const liabilitiesAndEquity = roundMoney(liabilitiesTotal + equityTotal);

  return {
    lines,
    trialBalance: { debit: trialDebit, credit: trialCredit, balanced: trialDebit === trialCredit },
    profitAndLoss: { income, expenses, incomeTotal, expenseTotal, net },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      currentEarnings: net,
      assetsTotal,
      liabilitiesAndEquity,
      balanced: assetsTotal === liabilitiesAndEquity,
    },
  };
}
