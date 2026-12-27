import { amountOrZero, toKsh, type MoneyCurrency } from "@/lib/office";

export type InvoiceCurrency = MoneyCurrency;
export type DepositRead = "FOUND" | "ABSENT" | "UNCLEAR" | "EXCLUDED";
export type InvoiceCheckStatus = "MATCH" | "MISMATCH" | "UNREADABLE" | "DEPOSIT_UNCLEAR" | "CURRENCY_UNCLEAR";

export type ParsedShippingInvoice = {
  readable: boolean;
  textLength: number;
  total: number | null;
  currency: InvoiceCurrency | null;
  currenciesFound: InvoiceCurrency[];
  deposit: number | null;
  depositStatus: DepositRead;
  depositIncluded: boolean;
  invoiceCount: number;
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

const PAYABLE_TOTAL = /\b(?:total\s+payable(?:\s+amount)?|grand\s+total(?:\s+amount)?(?:\s+in\s+(?:usd|kes|ksh))?|invoice\s+total|total\s+amount|amount\s+due|total\s+due|amount\s+payable|total\s+payable\s+amount|balance\s+due|net\s+amount)\b/i;
const PLAIN_TOTAL = /(?:^|\s)total(?:\s+amount)?(?:\s*:)?(?:\s|$)/i;
const SUBTOTAL = /\bsub[-\s]?total\b/i;
const IGNORE_TOTAL = /\b(?:tax\s+reporting|equivalent(?:\s+in)?|exchange\s+rate|in\s+dkk|dkk\s+total|vat\s+total|total\s+vat|total\s+tax)\b/i;
const DEPOSIT_LINE = /\b(?:container|cntr|equipment)\s+deposits?(?:\s+charges?)?\b|\bdeposit\s+charges?\b/i;
const DEPOSIT_NOTE = /\bsubject\s+to\s+container\s+deposit\b|\bdeposit\s+(?:is\s+)?(?:not\s+included|payable\s+separately|excluded)\b|\bnot\s+included\s+in\s+(?:the\s+)?(?:grand\s+)?total\b/i;
const DEPOSIT_TARIFF = /\b(?:tariff|terms(?:\s+and\s+conditions)?|schedule\s+of\s+deposits?|deposit\s+rates?)\b/i;
const BANKISH = /\b(?:paybill|pay\s*bill|m-?pesa|account\s+no|a\/c|iban|swift|bank|branch|sort\s+code)\b/i;
const RATE_LINE = /\b(?:exchange\s+rate|exch(?:ange)?\.?\s*rate|roe|rate\s+of\s+exchange)\b/i;
const DATE_LINE = /\b(?:invoice\s+date|due\s+date|dated)\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/i;
const INVOICE_NO = /\binvoice\s*(?:no\.?|number|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9/-]{2,})/gi;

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

function recoverLayout(text: string): string {
  return (text || "")
    .replace(/\u00a0/g, " ")
    .replace(/USDEquivalent/gi, "USD Equivalent")
    .replace(/KESEquivalent/gi, "KES Equivalent")
    .replace(/(\d\.\d{2})(?=\d)/g, "$1 ")
    .replace(/(\d\.\d{2})(?=[A-Za-z])/g, "$1 ");
}

function parseAmountToken(raw: string): number | null {
  const text = raw.replace(/\s/g, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  if (/\.\d{3,}$/.test(raw.replace(/,/g, ""))) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return roundMoney(value);
}

function looksLikeYear(value: number, raw: string): boolean {
  return !/[.,]/.test(raw) && value >= 2020 && value <= 2035;
}

function looksLikePaybill(value: number, raw: string, line: string): boolean {
  return BANKISH.test(line) && !/[.,]/.test(raw) && value >= 10000;
}

function moneyTokens(line: string): { raw: string; amount: number; index: number }[] {
  const found: { raw: string; amount: number; index: number }[] = [];
  const pattern = /([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line))) {
    const raw = match[1];
    if (/\d\.\d{3,}/.test(raw)) continue;
    const amount = parseAmountToken(raw);
    if (amount == null || amount <= 0) continue;
    if (looksLikeYear(amount, raw)) continue;
    if (looksLikePaybill(amount, raw, line)) continue;
    if (!/[.,]/.test(raw) && amount < 20 && !/\b(?:usd|kes|ksh)\b/i.test(line)) continue;
    found.push({ raw, amount, index: match.index });
  }
  return found;
}

function currenciesOnLine(line: string): InvoiceCurrency[] {
  const found = new Set<InvoiceCurrency>();
  if (/\b(?:USD|US\$)\b|\$\s*[0-9]/i.test(line)) found.add("USD");
  if (/\b(?:KSH|KES|KSHS)\b/i.test(line)) found.add("KSH");
  return [...found];
}

function headerColumns(lines: string[]): InvoiceCurrency[] {
  for (const line of lines) {
    const usd = line.search(/\bUSD\b/i);
    const kes = line.search(/\b(?:KES|KSH)\b/i);
    if (usd >= 0 && kes >= 0) return usd < kes ? ["USD", "KSH"] : ["KSH", "USD"];
  }
  return [];
}

function amountForCurrency(line: string, currency: InvoiceCurrency | null, columns: InvoiceCurrency[]): number | null {
  if (RATE_LINE.test(line) || BANKISH.test(line) || DATE_LINE.test(line) && !PAYABLE_TOTAL.test(line)) {
    if (!PAYABLE_TOTAL.test(line) && !DEPOSIT_LINE.test(line)) return null;
  }
  const tokens = moneyTokens(line);
  if (!tokens.length) return null;
  if (currency) {
    const labeled = currency === "USD"
      ? [...line.matchAll(/(?:USD|US\$|\$)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})/gi)]
      : [...line.matchAll(/(?:KSH|KES|KSHS)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})/gi)];
    const labeledAmounts = labeled.map((match) => parseAmountToken(match[1])).filter((value): value is number => value != null && value > 0);
    if (labeledAmounts.length) return labeledAmounts[labeledAmounts.length - 1];
    const lineCurrencies = currenciesOnLine(line);
    if (lineCurrencies.length && !lineCurrencies.includes(currency) && !columns.length) return null;
    if (columns.length === 2 && tokens.length >= 2) {
      const index = columns.indexOf(currency);
      if (index >= 0 && tokens[index]) return tokens[index].amount;
    }
  }
  return tokens[tokens.length - 1].amount;
}

function nearbyAmount(lines: string[], index: number, currency: InvoiceCurrency | null, columns: InvoiceCurrency[]): number | null {
  const same = amountForCurrency(lines[index] || "", currency, columns);
  if (same != null) return same;
  for (const offset of [1, 2, 3]) {
    const next = lines[index + offset];
    if (!next) continue;
    if (RATE_LINE.test(next) || IGNORE_TOTAL.test(next) || BANKISH.test(next)) continue;
    if (PAYABLE_TOTAL.test(next) || DEPOSIT_LINE.test(next)) continue;
    const amount = amountForCurrency(next, currency, columns);
    if (amount != null) return amount;
  }
  return null;
}

function detectCurrency(lines: string[], hint?: InvoiceCurrency | null): { currency: InvoiceCurrency | null; found: InvoiceCurrency[] } {
  const found = new Set<InvoiceCurrency>();
  for (const line of lines) {
    for (const currency of currenciesOnLine(line)) found.add(currency);
    if (/\bin\s+usd\b/i.test(line)) found.add("USD");
    if (/\bin\s+(?:kes|ksh)\b/i.test(line) && !/equivalent/i.test(line)) found.add("KSH");
  }
  const payable = [...lines].reverse().find((line) => PAYABLE_TOTAL.test(line) && !IGNORE_TOTAL.test(line));
  if (payable) {
    if (/\bUSD\b/i.test(payable) || /\bin\s+usd\b/i.test(payable)) return { currency: "USD", found: [...found] };
    if (/\b(?:KES|KSH)\b/i.test(payable) && !/equivalent/i.test(payable)) return { currency: "KSH", found: [...found] };
  }
  const list = [...found];
  if (list.length === 1) return { currency: list[0], found: list };
  if (hint && found.has(hint) && list.length > 1) return { currency: hint, found: list };
  if (found.has("USD") && /equivalent\s+in\s+(?:ksh|kes)/i.test(lines.join("\n"))) return { currency: "USD", found: list };
  return { currency: list.length === 1 ? list[0] : null, found: list };
}

function isChargeLine(line: string): boolean {
  if (PAYABLE_TOTAL.test(line) || SUBTOTAL.test(line) || IGNORE_TOTAL.test(line) || DEPOSIT_LINE.test(line)) return false;
  if (BANKISH.test(line) || RATE_LINE.test(line)) return false;
  return moneyTokens(line).length > 0 && /[A-Za-z]{3,}/.test(line);
}

function chargeSum(lines: string[], currency: InvoiceCurrency | null, columns: InvoiceCurrency[], includeDeposit: boolean): number {
  let sum = 0;
  for (const line of lines) {
    if (!includeDeposit && DEPOSIT_LINE.test(line)) continue;
    if (!includeDeposit && !isChargeLine(line)) continue;
    if (includeDeposit && !(isChargeLine(line) || DEPOSIT_LINE.test(line))) continue;
    const amount = amountForCurrency(line, currency, columns);
    if (amount != null) sum += amount;
  }
  return roundMoney(sum);
}

function nearly(a: number, b: number): boolean {
  return Math.abs(a - b) <= 0.05;
}

type DepositHit = { amount: number | null; excluded: boolean; unclear: boolean };

function readDeposit(lines: string[], currency: InvoiceCurrency | null, columns: InvoiceCurrency[], total: number | null): DepositHit {
  const text = lines.join("\n");
  if (DEPOSIT_NOTE.test(text)) {
    const noteLine = lines.find((line) => DEPOSIT_NOTE.test(line) || (/container\s+deposit/i.test(line) && /subject\s+to|not\s+included/i.test(text)));
    const amount = noteLine ? amountForCurrency(noteLine, currency, columns) ?? nearbyAmount(lines, lines.indexOf(noteLine), currency, columns) : null;
    return { amount, excluded: true, unclear: false };
  }

  const hits: { amount: number | null; tariff: boolean }[] = [];
  lines.forEach((line, index) => {
    if (!DEPOSIT_LINE.test(line) && !(/\bdeposit\b/i.test(line) && /container|cntr/i.test(line))) return;
    if (BANKISH.test(line)) return;
    const tariff = DEPOSIT_TARIFF.test(line) || DEPOSIT_TARIFF.test(lines[index - 1] || "") || DEPOSIT_TARIFF.test(lines[index + 1] || "");
    const tokens = moneyTokens(line).map((token) => token.amount);
    const picked = columns.length === 2
      ? amountForCurrency(line, currency, columns)
      : tokens.length > 1
        ? Math.max(...tokens)
        : amountForCurrency(line, currency, columns) ?? nearbyAmount(lines, index, currency, columns);
    hits.push({ amount: picked, tariff });
  });

  const charged = hits.filter((hit) => !hit.tariff);
  if (!charged.length) return { amount: 0, excluded: false, unclear: false };
  const readable = charged.filter((hit) => hit.amount != null && hit.amount > 0);
  if (!readable.length) return { amount: null, excluded: false, unclear: true };
  const amounts = [...new Set(readable.map((hit) => hit.amount as number))];
  if (amounts.length > 1) return { amount: null, excluded: false, unclear: true };
  const amount = amounts[0];
  if (total != null && amount > total + 0.05) return { amount, excluded: true, unclear: false };
  if (total != null) {
    const withDeposit = chargeSum(lines, currency, columns, true);
    const withoutDeposit = chargeSum(lines, currency, columns, false);
    if (withoutDeposit > 0 && nearly(withoutDeposit, total) && !nearly(withDeposit, total)) {
      return { amount, excluded: true, unclear: false };
    }
  }
  return { amount, excluded: false, unclear: false };
}

function findTotal(lines: string[], currency: InvoiceCurrency | null, columns: InvoiceCurrency[]): { amount: number | null; currency: InvoiceCurrency | null } {
  const ranked: { amount: number; currency: InvoiceCurrency | null; rank: number }[] = [];
  lines.forEach((line, index) => {
    if (SUBTOTAL.test(line) || IGNORE_TOTAL.test(line) || DEPOSIT_LINE.test(line) || BANKISH.test(line) || RATE_LINE.test(line)) return;
    const strong = PAYABLE_TOTAL.test(line);
    const plain = PLAIN_TOTAL.test(line) && !/\btotal\s+(?:vat|tax|dkk|kes\s+equivalent)/i.test(line);
    if (!strong && !plain) return;
    const amount = nearbyAmount(lines, index, currency, columns);
    if (amount == null) return;
    const lineCurrency = currenciesOnLine(line)[0] || currency;
    ranked.push({ amount, currency: lineCurrency, rank: strong ? 2 : 1 });
  });
  if (!ranked.length) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const next = lines[index + 1] || "";
      const standalone = moneyTokens(line);
      if (standalone.length === 1 && /^(?:USD|KES|KSH)?\s*[0-9,]+\.\d{2}$/i.test(line.replace(/\s+/g, " ").trim())) {
        if (/\b(?:USD|KES|KSH)\b/i.test(line) || /\b(?:USD|KES|KSH|equivalent)\b/i.test(next)) {
          return { amount: standalone[0].amount, currency: currenciesOnLine(line)[0] || currenciesOnLine(next)[0] || currency };
        }
      }
    }
    return { amount: null, currency };
  }
  const bestRank = Math.max(...ranked.map((row) => row.rank));
  const chosen = [...ranked].reverse().find((row) => row.rank === bestRank) || ranked[ranked.length - 1];
  return { amount: chosen.amount, currency: chosen.currency || currency };
}

function invoiceSections(text: string): string[] {
  const matches = [...text.matchAll(INVOICE_NO)].map((match) => match[1].toUpperCase()).filter((value) => /\d/.test(value));
  const unique = [...new Set(matches)];
  if (unique.length < 2) return [text];
  const parts: string[] = [];
  const splitter = new RegExp(`(?=invoice\\s*(?:no|number|#|num)?\\s*[:.]?\\s*(?:${unique.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "i");
  for (const part of text.split(splitter)) {
    if (part.trim()) parts.push(part);
  }
  return parts.length > 1 ? parts : [text];
}

function emptyParsed(note: string, textLength = 0): ParsedShippingInvoice {
  return {
    readable: false,
    textLength,
    total: null,
    currency: null,
    currenciesFound: [],
    deposit: null,
    depositStatus: "UNCLEAR",
    depositIncluded: false,
    invoiceCount: 0,
    note,
  };
}

function parseOneInvoice(text: string, hint?: InvoiceCurrency | null): ParsedShippingInvoice {
  const cleaned = recoverLayout(text);
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const textLength = cleaned.replace(/\s+/g, "").length;
  if (textLength < 12 || lines.length === 0) return emptyParsed("The shipping invoice could not be read.", textLength);

  const columns = headerColumns(lines);
  const detected = detectCurrency(lines, hint);
  const totalHit = findTotal(lines, detected.currency, columns);
  const currency = totalHit.currency || detected.currency;
  const deposit = readDeposit(lines, currency, columns, totalHit.amount);
  const readable = totalHit.amount != null;
  let depositStatus: DepositRead = "ABSENT";
  let depositIncluded = false;
  if (deposit.unclear) depositStatus = "UNCLEAR";
  else if (deposit.excluded) depositStatus = "EXCLUDED";
  else if (deposit.amount && deposit.amount > 0) {
    depositStatus = "FOUND";
    depositIncluded = true;
  }

  let note = "";
  if (!readable) note = "The shipping invoice total could not be read. Needs manual review.";
  else if (depositStatus === "UNCLEAR") note = "Container Deposit Charges appear on the invoice but the amount could not be read reliably. Needs manual review.";
  else if (depositStatus === "EXCLUDED") note = "A container deposit is listed separately and is not included in the invoice total.";
  else if (depositStatus === "ABSENT") note = "No charged Container Deposit Charges were found on the invoice.";
  else note = "Container Deposit Charges were read from a charged invoice line.";
  if (!currency && detected.found.length !== 1) note = `${note} The invoice currency could not be read.`.trim();

  return {
    readable,
    textLength,
    total: totalHit.amount,
    currency,
    currenciesFound: detected.found,
    deposit: depositStatus === "FOUND" || depositStatus === "EXCLUDED" ? deposit.amount : depositStatus === "ABSENT" ? 0 : null,
    depositStatus: readable ? depositStatus : "UNCLEAR",
    depositIncluded,
    invoiceCount: readable ? 1 : 0,
    note,
  };
}

export function parseShippingInvoiceText(text: string, preferredCurrency?: InvoiceCurrency | null): ParsedShippingInvoice {
  const sections = invoiceSections(recoverLayout(text || ""));
  if (sections.length === 1) return parseOneInvoice(sections[0], preferredCurrency);
  const parsed = sections.map((section) => parseOneInvoice(section, preferredCurrency)).filter((row) => row.readable && row.total != null);
  if (parsed.length <= 1) return parsed[0] || parseOneInvoice(text, preferredCurrency);
  const currencies = [...new Set(parsed.map((row) => row.currency).filter(Boolean))];
  if (currencies.length > 1) {
    return { ...parsed[0], readable: false, note: "This PDF has invoices in more than one currency. Needs manual review." };
  }
  const total = roundMoney(parsed.reduce((sum, row) => sum + (row.total || 0), 0));
  const included = parsed.filter((row) => row.depositStatus === "FOUND");
  const unclear = parsed.some((row) => row.depositStatus === "UNCLEAR");
  const excluded = parsed.filter((row) => row.depositStatus === "EXCLUDED");
  const deposit = included.length ? roundMoney(included.reduce((sum, row) => sum + (row.deposit || 0), 0)) : excluded[0]?.deposit ?? 0;
  return {
    readable: true,
    textLength: parsed.reduce((sum, row) => sum + row.textLength, 0),
    total,
    currency: parsed[0].currency,
    currenciesFound: parsed[0].currenciesFound,
    deposit: unclear ? null : deposit,
    depositStatus: unclear ? "UNCLEAR" : included.length ? "FOUND" : excluded.length ? "EXCLUDED" : "ABSENT",
    depositIncluded: included.length > 0,
    invoiceCount: parsed.length,
    note: `This PDF contains ${parsed.length} invoices. The payable totals were added together.`,
  };
}

export function expectedFromInvoice(parsed: ParsedShippingInvoice): number | null {
  if (!parsed.readable || parsed.total == null) return null;
  if (parsed.depositStatus === "UNCLEAR") return null;
  const deposit = parsed.depositStatus === "FOUND" && parsed.depositIncluded ? parsed.deposit ?? 0 : 0;
  const expected = roundMoney(parsed.total - deposit);
  if (expected < 0) return null;
  return expected;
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
    invoiceDeposit: input.parsed.depositStatus === "FOUND" || input.parsed.depositStatus === "EXCLUDED" ? input.parsed.deposit : input.parsed.depositStatus === "ABSENT" ? 0 : null,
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
      note: input.parsed.note || "The shipping invoice could not be verified. Needs manual review.",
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
  if (expectedInvoice == null || expectedInvoice < 0) {
    return {
      ...base,
      status: "DEPOSIT_UNCLEAR",
      flagged: true,
      expected: null,
      difference: null,
      conversionNote: "",
      note: "The expected payment could not be calculated safely from the invoice. Needs manual review.",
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
    ? "Expected amount is invoice total minus charged Container Deposit Charges."
    : input.parsed.depositStatus === "EXCLUDED"
      ? "A container deposit is listed separately and was not subtracted from the invoice total."
      : "No charged Container Deposit Charges were found, so the expected amount is the full invoice total.";
  const multi = input.parsed.invoiceCount > 1 ? ` ${input.parsed.note}` : "";
  return {
    ...base,
    status: match ? "MATCH" : "MISMATCH",
    flagged: !match,
    expected,
    difference,
    conversionNote,
    note: `${match ? "The typed amount matches the shipping invoice." : "The typed amount does not match the shipping invoice."} ${depositBit}${multi}`.trim(),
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
