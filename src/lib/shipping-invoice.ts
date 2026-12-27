import { amountOrZero, toKsh, type MoneyCurrency } from "@/lib/office";

export type InvoiceCurrency = MoneyCurrency;
export type DepositRead = "FOUND" | "ABSENT" | "UNCLEAR";
export type InvoiceCheckStatus = "MATCH" | "MISMATCH" | "UNREADABLE" | "DEPOSIT_UNCLEAR" | "CURRENCY_UNCLEAR";

export type ParsedShippingInvoice = {
  readable: boolean;
  textLength: number;
  total: number | null;
  currency: InvoiceCurrency | null;
  currenciesFound: InvoiceCurrency[];
  deposit: number | null;
  depositStatus: DepositRead;
  note: string;
};

export type InvoiceCheck = {
  status: InvoiceCheckStatus;
  flagged: boolean;
  invoiceTotal: number | null;
  invoiceDeposit: number | null;
  depositStatus: DepositRead | null;
  expected: number | null;
  invoiceCurrency: InvoiceCurrency | null;
  typedAmount: number;
  typedCurrency: InvoiceCurrency;
  difference: number | null;
  fxRate: number;
  conversionNote: string;
  note: string;
  fileId: string;
  fileName: string;
};

const DEPOSIT_LABEL = /\b(?:container|cntr|equipment|security|refundable)\s+deposit(?:\s+charges?)?\b|\bdeposit\s+charges?\b|\bcntr\.?\s*dep(?:osit)?\b/i;
const WEAK_DEPOSIT = /\bdeposit\b/i;
const BANK_DEPOSIT = /\b(?:please\s+)?deposit\s+(?:payment|the\s+amount|to|into)\b|\bbank\s+deposit\b/i;
const TOTAL_STRONG = /\b(?:invoice\s+total|grand\s+total|total\s+amount|amount\s+due|total\s+due|amount\s+payable|net\s+amount|total\s+payable|balance\s+due)\b/i;
const TOTAL_PLAIN = /\btotal\b/i;
const SUBTOTAL = /\bsub[-\s]?total\b/i;
const VAT_LINE = /\b(?:vat|tax)\b/i;

export function normalizeInvoiceCurrency(value: string | null | undefined): InvoiceCurrency | null {
  const text = (value || "").trim().toUpperCase().replace(/[^A-Z$]/g, "");
  if (!text) return null;
  if (text === "USD" || text === "US$" || text === "$" || text === "US") return "USD";
  if (text === "KSH" || text === "KES" || text === "KSHS" || text === "KESH") return "KSH";
  return null;
}

export function officeCurrency(value: string | null | undefined): InvoiceCurrency {
  return normalizeInvoiceCurrency(value) === "USD" ? "USD" : "KSH";
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseAmountToken(raw: string): number | null {
  const text = raw.replace(/\s/g, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return roundMoney(value);
}

function amountsOnLine(line: string): number[] {
  const found: number[] = [];
  const pattern = /(?:USD|US\$|\$|KSH|KES|KSHS)?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line))) {
    const amount = parseAmountToken(match[1]);
    if (amount != null && amount > 0) found.push(amount);
  }
  return found;
}

function currenciesOnLine(line: string): InvoiceCurrency[] {
  const found = new Set<InvoiceCurrency>();
  if (/\b(?:USD|US\$)\b|\$\s*[0-9]/i.test(line)) found.add("USD");
  if (/\b(?:KSH|KES|KSHS)\b/i.test(line)) found.add("KSH");
  return [...found];
}

function lastAmount(line: string): number | null {
  const amounts = amountsOnLine(line);
  return amounts.length ? amounts[amounts.length - 1] : null;
}

function nearbyAmount(lines: string[], index: number): number | null {
  const same = lastAmount(lines[index] || "");
  if (same != null) return same;
  for (const offset of [1, -1, 2]) {
    const next = lines[index + offset];
    if (!next) continue;
    if (TOTAL_STRONG.test(next) || TOTAL_PLAIN.test(next) || DEPOSIT_LABEL.test(next)) continue;
    const amount = lastAmount(next);
    if (amount != null) return amount;
  }
  return null;
}

function pickCurrency(lines: string[], preferred?: InvoiceCurrency | null): { currency: InvoiceCurrency | null; found: InvoiceCurrency[] } {
  const found = new Set<InvoiceCurrency>();
  for (const line of lines) {
    for (const currency of currenciesOnLine(line)) found.add(currency);
  }
  const list = [...found];
  if (preferred && found.has(preferred)) return { currency: preferred, found: list };
  if (list.length === 1) return { currency: list[0], found: list };
  return { currency: null, found: list };
}

function amountForCurrency(line: string, currency: InvoiceCurrency | null): number | null {
  if (!currency) return lastAmount(line);
  const pattern = currency === "USD"
    ? /(?:USD|US\$|\$)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi
    : /(?:KSH|KES|KSHS)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi;
  const matches = [...line.matchAll(pattern)].map((match) => parseAmountToken(match[1])).filter((value): value is number => value != null);
  if (matches.length) return matches[matches.length - 1];
  const lineCurrencies = currenciesOnLine(line);
  if (lineCurrencies.length && !lineCurrencies.includes(currency)) return null;
  return lastAmount(line);
}

export function parseShippingInvoiceText(text: string, preferredCurrency?: InvoiceCurrency | null): ParsedShippingInvoice {
  const cleaned = (text || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const textLength = cleaned.replace(/\s+/g, "").length;
  if (textLength < 12 || lines.length === 0) {
    return { readable: false, textLength, total: null, currency: null, currenciesFound: [], deposit: null, depositStatus: "UNCLEAR", note: "The shipping invoice could not be read." };
  }

  const { currency, found } = pickCurrency(lines, preferredCurrency);
  let total: number | null = null;
  let totalCurrency = currency;
  for (const line of lines) {
    if (SUBTOTAL.test(line)) continue;
    if (TOTAL_STRONG.test(line) || (TOTAL_PLAIN.test(line) && !VAT_LINE.test(line) && !DEPOSIT_LABEL.test(line))) {
      const amount = amountForCurrency(line, preferredCurrency || currency) ?? nearbyAmount(lines, lines.indexOf(line));
      if (amount != null) {
        total = amount;
        const lineCurrencies = currenciesOnLine(line);
        if (lineCurrencies.length === 1) totalCurrency = lineCurrencies[0];
      }
    }
  }

  const depositHits: { amount: number | null; strong: boolean }[] = [];
  lines.forEach((line, index) => {
    if (BANK_DEPOSIT.test(line)) return;
    if (DEPOSIT_LABEL.test(line)) {
      depositHits.push({ amount: amountForCurrency(line, preferredCurrency || currency) ?? nearbyAmount(lines, index), strong: true });
      return;
    }
    if (WEAK_DEPOSIT.test(line) && /container|cntr|equipment|refund/i.test(line)) {
      depositHits.push({ amount: nearbyAmount(lines, index), strong: true });
    }
  });

  let depositStatus: DepositRead = "ABSENT";
  let deposit: number | null = 0;
  if (depositHits.length) {
    const readable = depositHits.filter((hit) => hit.amount != null && hit.amount > 0);
    if (readable.length === 1 || (readable.length > 1 && readable.every((hit) => hit.amount === readable[0].amount))) {
      depositStatus = "FOUND";
      deposit = readable[0].amount;
    } else {
      depositStatus = "UNCLEAR";
      deposit = null;
    }
  }

  const readable = total != null;
  let note = "";
  if (!readable) note = "The shipping invoice total could not be read.";
  else if (depositStatus === "UNCLEAR") note = "Container Deposit Charges appear on the invoice but the amount could not be read reliably.";
  else if (depositStatus === "ABSENT") note = "No Container Deposit Charges were found on the invoice.";
  else note = "Container Deposit Charges were read from the invoice.";
  if (!totalCurrency && found.length > 1) note = `${note} The invoice shows more than one currency.`.trim();
  if (!totalCurrency && found.length === 0) note = `${note} The invoice currency could not be read.`.trim();

  return {
    readable,
    textLength,
    total,
    currency: totalCurrency,
    currenciesFound: found,
    deposit,
    depositStatus: readable ? depositStatus : "UNCLEAR",
    note,
  };
}

export function expectedFromInvoice(parsed: ParsedShippingInvoice): number | null {
  if (!parsed.readable || parsed.total == null) return null;
  if (parsed.depositStatus === "UNCLEAR") return null;
  const deposit = parsed.depositStatus === "FOUND" ? parsed.deposit ?? 0 : 0;
  return roundMoney(parsed.total - deposit);
}

function convertAmount(amount: number, from: InvoiceCurrency, to: InvoiceCurrency, fxRate: number): number {
  if (from === to) return roundMoney(amount);
  const ksh = toKsh(amount, from, fxRate);
  if (to === "KSH") return ksh;
  const rate = fxRate > 0 ? fxRate : 135;
  return roundMoney(ksh / rate);
}

export function compareShippingInvoice(input: {
  parsed: ParsedShippingInvoice;
  typedAmount: number;
  typedCurrency: InvoiceCurrency;
  fxRate: number;
  fileId?: string;
  fileName?: string;
}): InvoiceCheck {
  const typedAmount = amountOrZero(input.typedAmount);
  const typedCurrency = officeCurrency(input.typedCurrency);
  const fxRate = input.fxRate > 0 ? input.fxRate : 135;
  const base = {
    invoiceTotal: input.parsed.total,
    invoiceDeposit: input.parsed.depositStatus === "FOUND" ? input.parsed.deposit : input.parsed.depositStatus === "ABSENT" ? 0 : null,
    depositStatus: input.parsed.depositStatus,
    invoiceCurrency: input.parsed.currency,
    typedAmount,
    typedCurrency,
    fxRate,
    fileId: input.fileId || "",
    fileName: input.fileName || "",
  };

  if (!input.parsed.readable || input.parsed.total == null) {
    return {
      ...base,
      status: "UNREADABLE",
      flagged: true,
      expected: null,
      difference: null,
      conversionNote: "",
      note: input.parsed.note || "The shipping invoice could not be verified.",
    };
  }

  if (input.parsed.depositStatus === "UNCLEAR") {
    return {
      ...base,
      status: "DEPOSIT_UNCLEAR",
      flagged: true,
      expected: null,
      difference: null,
      conversionNote: "",
      note: input.parsed.note,
    };
  }

  const expectedInvoice = expectedFromInvoice(input.parsed);
  if (expectedInvoice == null) {
    return {
      ...base,
      status: "UNREADABLE",
      flagged: true,
      expected: null,
      difference: null,
      conversionNote: "",
      note: "The expected payment could not be calculated from the invoice.",
    };
  }

  if (!input.parsed.currency) {
    return {
      ...base,
      status: "CURRENCY_UNCLEAR",
      flagged: true,
      expected: expectedInvoice,
      difference: roundMoney(typedAmount - expectedInvoice),
      conversionNote: "",
      note: "The invoice currency could not be read, so the typed amount was not treated as a match.",
    };
  }

  let conversionNote = "";
  let expected = expectedInvoice;
  if (input.parsed.currency !== typedCurrency) {
    expected = convertAmount(expectedInvoice, input.parsed.currency, typedCurrency, fxRate);
    conversionNote = `Invoice amounts are ${input.parsed.currency}. Compared in ${typedCurrency} using 1 USD = ${fxRate} KSH.`;
  }

  const difference = roundMoney(typedAmount - expected);
  const match = Math.abs(difference) <= 0.009;
  const depositBit = input.parsed.depositStatus === "FOUND"
    ? `Expected amount is invoice total minus Container Deposit Charges.`
    : `No Container Deposit Charges were found, so the expected amount is the full invoice total.`;
  return {
    ...base,
    status: match ? "MATCH" : "MISMATCH",
    flagged: !match,
    expected,
    difference,
    conversionNote,
    note: match
      ? `The typed amount matches the shipping invoice. ${depositBit}`
      : `The typed amount does not match the shipping invoice. ${depositBit}`,
  };
}

export function invoiceCheckNeedsAck(status: string | null | undefined): boolean {
  return Boolean(status && status !== "MATCH");
}

export function formatInvoiceMoney(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  const unit = officeCurrency(currency);
  return `${unit} ${amount.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function invoiceCheckFromPayment(payment: {
  invoiceCheckStatus?: string | null;
  invoiceTotal?: { toString(): string } | number | null;
  invoiceDeposit?: { toString(): string } | number | null;
  invoiceDepositStatus?: string | null;
  invoiceExpected?: { toString(): string } | number | null;
  invoiceCurrency?: string | null;
  invoiceTypedAmount?: { toString(): string } | number | null;
  invoiceTypedCurrency?: string | null;
  invoiceDifference?: { toString(): string } | number | null;
  invoiceFxRate?: { toString(): string } | number | null;
  invoiceConversionNote?: string | null;
  invoiceCheckNote?: string | null;
  invoiceCheckedFileId?: string | null;
  amount?: { toString(): string } | number | null;
  currency?: string | null;
}): InvoiceCheck | null {
  if (!payment.invoiceCheckStatus) return null;
  const num = (value: { toString(): string } | number | null | undefined) => (value == null || value === "" ? null : Number(value));
  return {
    status: payment.invoiceCheckStatus as InvoiceCheckStatus,
    flagged: invoiceCheckNeedsAck(payment.invoiceCheckStatus),
    invoiceTotal: num(payment.invoiceTotal),
    invoiceDeposit: num(payment.invoiceDeposit),
    depositStatus: (payment.invoiceDepositStatus as DepositRead | null) ?? null,
    expected: num(payment.invoiceExpected),
    invoiceCurrency: payment.invoiceCurrency ? officeCurrency(payment.invoiceCurrency) : null,
    typedAmount: num(payment.invoiceTypedAmount) ?? num(payment.amount) ?? 0,
    typedCurrency: officeCurrency(payment.invoiceTypedCurrency || payment.currency),
    difference: num(payment.invoiceDifference),
    fxRate: num(payment.invoiceFxRate) ?? 135,
    conversionNote: payment.invoiceConversionNote || "",
    note: payment.invoiceCheckNote || "",
    fileId: payment.invoiceCheckedFileId || "",
    fileName: "",
  };
}
