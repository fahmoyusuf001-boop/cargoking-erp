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

const PAYABLE_TOTAL = /\b(?:total\s+payable\s+amount(?:\s+(?:usd|kes|ksh))?|grand\s+total(?:\s+amount)?(?:\s+in\s+(?:usd|kes|ksh))?|invoice\s+total|total\s+amount|amount\s+due|total\s+due|amount\s+payable|balance\s+due|total\s+usd|total\s+estimated\s+charges|total\s+including\s+tax)\b/i;
const PLAIN_TOTAL = /(?:^|\s)total(?:\s+amount)?(?:\s*:)?(?:\s|$)/i;
const TOTAL_HEADER = /\btotal\s+charges\b|\bparticulars\b.*\btotal\s+amount\b|\btotal\s+amount\b.*\b(?:vat|particulars)\b/i;
const SUBTOTAL = /\bsub[-\s]?total\b/i;
const IGNORE_TOTAL = /\b(?:tax\s+reporting|tax\s+specification|equivalent(?:\s+in)?|exchange\s+rate|in\s+dkk|dkk\s+total|vat\s+total|total\s+vat|total\s+tax(?:es)?|total\s+net\s+amount|total\s+excluding\s+tax|net\s+amount|total\s+weight|total\s+volume|total\s+no\.?\s+of|packages?)\b/i;
const DEPOSIT_CHARGE = /\b(?:container|cntr|equipment)\s+deposits?(?:\s+charges?)?\b|\bdeposit\s+charges?\b/i;
const DEPOSIT_NOTE = /\bsubject\s+to(?:\s+payment\s+of)?\s+container\s+deposit\b|\bdeposit\s+amount\s+of\b|\bdeposit\s+(?:is\s+)?(?:not\s+included|payable\s+separately|excluded)\b|\bnot\s+included\s+in\s+(?:the\s+)?(?:grand\s+)?total\b|\bwould\s+be\s+collected\b/i;
const DEPOSIT_TARIFF = /\b(?:tariff|terms(?:\s+and\s+conditions)?|schedule\s+of\s+deposits?|deposit\s+rates?|std\s+local\s+\(container\s+deposit\))/i;
const BANKISH = /\b(?:paybill|pay\s*bill|m-?pesa|account\s+no|account\s+number|a\/c|iban|swift|bank|branch|sort\s+code|vat\s+number|commercial\s+register)\b/i;
const RATE_LINE = /\b(?:exchange\s+rate|exch(?:ange)?\.?\s*rate|roe|rate\s+of\s+exchange|invoiceex\.\s*rate)\b/i;
const TAX_PAGE = /\btax\s+specification\b|\bonly\s+for\s+tax\s+reporting\b/i;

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
    .replace(/Equivalentin/gi, "Equivalent in")
    .replace(/\b\d{4}\.\d{2}\.\d{2}\b/g, " ")
    .replace(/\b0\d{3}\.\d{2}\.\d{2}\b/g, " ")
    .replace(/(\d\.\d{2})(?=\d)/g, "$1 ")
    .replace(/(\d\.\d{2})(?=[A-Za-z])/g, "$1 ");
}

function parseAmountToken(raw: string): number | null {
  const text = raw.replace(/\s/g, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return roundMoney(value);
}

function withoutDates(line: string): string {
  return line
    .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, " ")
    .replace(/\b\d{1,2}-[A-Za-z]{3}-\d{2,4}\b/g, " ")
    .replace(/\b[A-Za-z]{3}\s+\d{1,2},\s+\d{4}\b/g, " ");
}

function moneyTokens(line: string): { raw: string; amount: number }[] {
  const found: { raw: string; amount: number }[] = [];
  const source = withoutDates(line);
  const pattern = /([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const raw = match[1];
    if (/\d\.\d{3,}/.test(raw)) continue;
    const amount = parseAmountToken(raw);
    if (amount == null || amount <= 0) continue;
    if (!/[.,]/.test(raw) && amount >= 2020 && amount <= 2035) continue;
    if (!/[.,]/.test(raw) && amount >= 100000) continue;
    if (BANKISH.test(line) && !/[.,]/.test(raw) && amount >= 10000) continue;
    if (!/[.,]/.test(raw) && amount < 20 && !/\b(?:usd|kes|ksh)\b/i.test(source)) continue;
    found.push({ raw, amount });
  }
  return found;
}

function currenciesOnLine(line: string): InvoiceCurrency[] {
  const found = new Set<InvoiceCurrency>();
  if (/\b(?:USD|US\$)\b|\$\s*[0-9]/i.test(line)) found.add("USD");
  if (/\b(?:KSH|KES|KSHS)\b/i.test(line)) found.add("KSH");
  return [...found];
}

function mangledKesDollar(amount: number, text: string): boolean {
  const tail = amount.toFixed(2).replace(".", "");
  const kes = [...text.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+\.\d{2}|[0-9]{6,}\.\d{2})/g)]
    .map((match) => match[1].replace(/,/g, ""));
  return kes.some((value) => value.replace(".", "").endsWith(tail) && Number(value) > amount * 5);
}

function fxUsdAmount(amounts: number[]): number | null {
  let best: { usd: number; kes: number } | null = null;
  for (let index = 0; index < amounts.length - 1; index += 1) {
    const usd = amounts[index];
    const kes = amounts[index + 1];
    if (!(usd >= 20) || !(kes >= 2000) || !(kes > usd)) continue;
    const ratio = kes / usd;
    if (ratio >= 100 && ratio <= 200) {
      if (!best || kes > best.kes) best = { usd, kes };
    }
  }
  return best?.usd ?? null;
}

function labeledAmount(line: string, currency: InvoiceCurrency): number | null {
  const pattern = currency === "USD"
    ? /(?:USD|US\$)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})|([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2})\s*(?:USD|US\$)/gi
    : /(?:KSH|KES|KSHS)\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2}|[0-9]{2,})|([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{1,2})\s*(?:KSH|KES)/gi;
  const amounts = [...line.matchAll(pattern)]
    .map((match) => parseAmountToken(match[1] || match[2] || ""))
    .filter((value): value is number => value != null && value > 0);
  return amounts.length ? amounts[amounts.length - 1] : null;
}

function amountForCurrency(line: string, currency: InvoiceCurrency | null): number | null {
  if ((RATE_LINE.test(line) || BANKISH.test(line)) && !PAYABLE_TOTAL.test(line) && !DEPOSIT_CHARGE.test(line)) return null;
  const tokens = moneyTokens(line).map((token) => token.amount);
  if (!tokens.length) return null;
  if (currency) {
    if (currency === "USD") {
      const paired = fxUsdAmount(tokens);
      if (paired != null) return paired;
    }
    const labeled = labeledAmount(line, currency);
    if (labeled != null) return labeled;
    if (currency === "KSH") {
      const paired = fxUsdAmount(tokens);
      if (paired != null) {
        const kes = tokens.find((amount) => amount > paired && amount / paired >= 100 && amount / paired <= 200);
        if (kes != null) return kes;
      }
    }
    const lineCurrencies = currenciesOnLine(line);
    if (lineCurrencies.length && !lineCurrencies.includes(currency)) return null;
  }
  if (tokens.length === 1) return tokens[0];
  const paired = fxUsdAmount(tokens);
  if (paired != null && currency !== "KSH") return paired;
  return tokens[tokens.length - 1];
}

function amountOnlyLine(line: string): boolean {
  const letters = line.replace(/[^A-Za-z]/g, "");
  return moneyTokens(line).length > 0 && letters.length <= 6;
}

function nearbyAmount(lines: string[], index: number, currency: InvoiceCurrency | null): number | null {
  const same = amountForCurrency(lines[index] || "", currency);
  if (same != null) return same;
  for (const offset of [1, 2, 3]) {
    const next = lines[index + offset];
    if (!next) continue;
    if (RATE_LINE.test(next) || IGNORE_TOTAL.test(next) || BANKISH.test(next) || TAX_PAGE.test(next)) continue;
    if (PAYABLE_TOTAL.test(next) || DEPOSIT_CHARGE.test(next)) continue;
    if (!amountOnlyLine(next) && !/^(?:USD|US\$|KES|KSH)\s+[0-9]/i.test(next)) continue;
    const amount = amountForCurrency(next, currency);
    if (amount != null) return amount;
  }
  return null;
}

function detectCurrency(lines: string[], hint?: InvoiceCurrency | null): { currency: InvoiceCurrency | null; found: InvoiceCurrency[] } {
  const text = lines.join("\n");
  const found = new Set<InvoiceCurrency>();
  for (const line of lines) {
    for (const currency of currenciesOnLine(line)) found.add(currency);
    if (/\bin\s+usd\b|\bamount\s+usd\b|\bcurrency:\s*usd\b|\binvoice\s+currency\s+usd\b/i.test(line)) found.add("USD");
    if (/\bin\s+(?:kes|ksh)\b|\bamount\s*\(?ksh\)?/i.test(line) && !/equivalent/i.test(line)) found.add("KSH");
  }
  if (/\b(?:currency|invoice\s+currency)\s*:?\s*USD\b/i.test(text) || /\bUSD\s+payments\b/i.test(text)) {
    return { currency: "USD", found: [...found, "USD"] };
  }
  if (/\btotal\s+payable\s+usd\b|\btotal\s+usd\b|\bgrand\s+total\s+amount\s+in\s+usd\b|\bamount\s+in\s+usd\b/i.test(text)) {
    return { currency: "USD", found: [...found, "USD"] };
  }
  const list = [...found];
  if (list.length === 1) return { currency: list[0], found: list };
  if (found.has("USD")) return { currency: "USD", found: list };
  if (hint && found.has(hint)) return { currency: hint, found: list };
  return { currency: list.length === 1 ? list[0] : hint ?? null, found: list };
}

function usdFromKesGross(lines: string[]): number | null {
  const text = lines.join("\n");
  const rateMatch = text.match(/\brate\s+of\s+exchange\s+([0-9]+(?:\.[0-9]+)?)/i);
  const grossMatch = text.match(/\bgross\s+amount\s+([0-9,]+\.\d{2})/i);
  if (!rateMatch || !grossMatch) return null;
  const rate = Number(rateMatch[1]);
  const gross = Number(grossMatch[1].replace(/,/g, ""));
  if (!(rate >= 100 && rate <= 200) || !(gross > 0)) return null;
  const usd = roundMoney(gross / rate);
  if (!(usd >= 20 && usd < 100000)) return null;
  if (Math.abs(usd * rate - gross) > 1) return null;
  return usd;
}

function findTotal(lines: string[], currency: InvoiceCurrency | null): { amount: number | null; currency: InvoiceCurrency | null } {
  const ranked: { amount: number; currency: InvoiceCurrency | null; rank: number }[] = [];
  lines.forEach((line, index) => {
    if (SUBTOTAL.test(line) || DEPOSIT_CHARGE.test(line) || BANKISH.test(line) || RATE_LINE.test(line) || TAX_PAGE.test(line)) return;
    if (TOTAL_HEADER.test(line) && moneyTokens(line).length === 0) return;
    if (IGNORE_TOTAL.test(line) && !PAYABLE_TOTAL.test(line)) return;
    const strong = PAYABLE_TOTAL.test(line) && !/\btotal\s+payable\s+amounts\b/i.test(line);
    const plain = PLAIN_TOTAL.test(line) && !/\btotal\s+(?:vat|tax|dkk|charges|net)\b/i.test(line);
    const usdBare = /^USD\s+[0-9,]+\.\d{2}\b/i.test(line) && moneyTokens(line).length >= 1;
    if (!strong && !plain && !usdBare) return;
    const amount = nearbyAmount(lines, index, currency);
    if (amount == null) return;
    if (currency === "USD" && amount >= 100000) return;
    if (currency === "USD" && mangledKesDollar(amount, lines.join("\n"))) return;
    const rank = /\btotal\s+payable\b|\bgrand\s+total\b|\btotal\s+usd\b|\btotal\s+estimated\s+charges\b/i.test(line) ? 3 : strong || usdBare ? 2 : 1;
    ranked.push({ amount, currency: currenciesOnLine(line)[0] || currency, rank });
  });
  if (!ranked.length) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const next = lines[index + 1] || "";
      const standalone = moneyTokens(line);
      if (standalone.length === 1 && /^[0-9,]+\.\d{2}$/.test(line.replace(/\s+/g, ""))) {
        if (/\b(?:USD|KES|KSH|equivalent)\b/i.test(next) || /\bUSD\b/i.test(line)) {
          return { amount: standalone[0].amount, currency: currency || "USD" };
        }
      }
    }
    return { amount: null, currency };
  }
  const bestRank = Math.max(...ranked.map((row) => row.rank));
  const chosen = [...ranked].reverse().find((row) => row.rank === bestRank) || ranked[ranked.length - 1];
  return { amount: chosen.amount, currency: chosen.currency === "KSH" && currency === "USD" ? "USD" : chosen.currency || currency };
}

type DepositHit = { amount: number | null; excluded: boolean; unclear: boolean };

function readDeposit(lines: string[], currency: InvoiceCurrency | null, total: number | null): DepositHit {
  const text = lines.join("\n");
  if (DEPOSIT_NOTE.test(text) && !lines.some((line) => DEPOSIT_CHARGE.test(line) && moneyTokens(line).length > 0 && !DEPOSIT_NOTE.test(line) && !DEPOSIT_TARIFF.test(line))) {
    return { amount: null, excluded: true, unclear: false };
  }

  const hits: number[] = [];
  let sawCharge = false;
  lines.forEach((line, index) => {
    if (!DEPOSIT_CHARGE.test(line) && !(/\bdeposit\b/i.test(line) && /container|cntr/i.test(line))) return;
    if (BANKISH.test(line) || DEPOSIT_NOTE.test(line) || DEPOSIT_TARIFF.test(line) || DEPOSIT_TARIFF.test(lines[index - 1] || "")) return;
    if (/\bwould\s+be\s+collected\b/i.test(line) || /\bper\s+container\b/i.test(line) && !moneyTokens(line).length) return;
    sawCharge = true;
    const tokens = moneyTokens(line).map((token) => token.amount);
    if (!tokens.length) return;
    const paired = currency === "USD" ? fxUsdAmount(tokens) : null;
    const amount = paired ?? (tokens.length > 1 ? Math.max(...tokens) : amountForCurrency(line, currency));
    if (amount != null && amount > 0) hits.push(amount);
  });

  if (!sawCharge) return { amount: 0, excluded: false, unclear: false };
  if (!hits.length) return { amount: null, excluded: false, unclear: true };
  const amount = roundMoney(hits.reduce((sum, value) => sum + value, 0));
  if (total != null && amount > total + 0.05) return { amount, excluded: true, unclear: false };
  return { amount, excluded: false, unclear: false };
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
  if (TAX_PAGE.test(cleaned) && !/\btotal\s+payable\s+amount\b/i.test(cleaned)) return emptyParsed("Tax reporting pages are ignored.", textLength);
  if (/\bpage\s+[2-9]\s+of\s+[2-9]\b/i.test(cleaned) && !/\btotal\s+payable\s+amount\b|\bgrand\s+total\b|\btotal\s+usd\b|\btotal\s+amount\s+[0-9]/i.test(cleaned) && !/^USD\s+[0-9,]+\.\d{2}/im.test(cleaned)) {
    return emptyParsed("Continuation pages without a payable total are ignored.", textLength);
  }

  const detected = detectCurrency(lines, hint);
  const totalHit = findTotal(lines, detected.currency);
  if (totalHit.amount == null && (detected.currency === "USD" || detected.currency == null)) {
    const recovered = usdFromKesGross(lines);
    if (recovered != null) {
      totalHit.amount = recovered;
      totalHit.currency = "USD";
    }
  }
  const currency = totalHit.currency || detected.currency;
  const deposit = readDeposit(lines, currency, totalHit.amount);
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
    depositStatus: readable || depositStatus === "FOUND" || depositStatus === "EXCLUDED" ? depositStatus : "UNCLEAR",
    depositIncluded,
    invoiceCount: readable ? 1 : 0,
    note,
  };
}

function invoicePages(text: string): string[] {
  const pages = recoverLayout(text || "").split(/\n\s*\n/).map((page) => page.trim()).filter(Boolean);
  return pages.length ? pages : [text];
}

function combineInvoices(parsed: ParsedShippingInvoice[]): ParsedShippingInvoice {
  if (parsed.length === 1) return parsed[0];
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

function withCarriedDeposit(invoice: ParsedShippingInvoice, pages: ParsedShippingInvoice[]): ParsedShippingInvoice {
  if (invoice.depositStatus === "FOUND" || invoice.depositStatus === "UNCLEAR") return invoice;
  const carried = pages.find((page) => !page.readable && page.depositStatus === "FOUND" && page.deposit != null && invoice.total != null && page.deposit <= invoice.total + 0.05);
  if (!carried || carried.deposit == null) return invoice;
  return {
    ...invoice,
    deposit: carried.deposit,
    depositStatus: "FOUND",
    depositIncluded: true,
    note: "Container Deposit Charges were read from a charged invoice line.",
  };
}

export function parseShippingInvoiceText(text: string, preferredCurrency?: InvoiceCurrency | null): ParsedShippingInvoice {
  const pages = invoicePages(text);
  const pageParses = pages.map((page) => parseOneInvoice(page, preferredCurrency));
  const parsedPages = pageParses.filter((row) => row.readable && row.total != null);
  if (parsedPages.length <= 1) {
    const invoiceNos = [...text.matchAll(/\binvoice\s*(?:no\.?|number|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9/-]{2,})/gi)]
      .map((match) => match[1].toUpperCase())
      .filter((value) => /\d/.test(value));
    const uniqueNos = [...new Set(invoiceNos)];
    if (uniqueNos.length > 1) {
      const splitter = new RegExp(`(?=invoice\\s*(?:no\\.?|number|#)\\s*[:.]?\\s*(?:${uniqueNos.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "i");
      const parts = text.split(splitter).map((part) => parseOneInvoice(part, preferredCurrency)).filter((row) => row.readable && row.total != null);
      if (parts.length > 1) return combineInvoices(parts);
    }
  }
  const uniquePages = parsedPages.filter((row, index, all) => all.findIndex((other) => other.total === row.total && other.deposit === row.deposit) === index);
  if (uniquePages.length > 1) return combineInvoices(uniquePages);
  if (uniquePages.length === 1) return withCarriedDeposit(uniquePages[0], pageParses);
  if (parsedPages.length === 1) return withCarriedDeposit(parsedPages[0], pageParses);
  return parseOneInvoice(text, preferredCurrency);
}

export function expectedFromInvoice(parsed: ParsedShippingInvoice): number | null {
  if (!parsed.readable || parsed.total == null) return null;
  if (parsed.depositStatus === "UNCLEAR") return null;
  const deposit = parsed.depositStatus === "FOUND" && parsed.depositIncluded ? parsed.deposit ?? 0 : 0;
  const expected = roundMoney(parsed.total - deposit);
  if (expected < 0) return null;
  return expected;
}

function amountsAgree(typed: number, expected: number, currency: InvoiceCurrency): boolean {
  if (Math.abs(roundMoney(typed - expected)) <= 0.009) return true;
  if (currency !== "USD" || !Number.isInteger(typed)) return false;
  return typed === Math.floor(expected + 1e-9) || typed === Math.ceil(expected - 1e-9);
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
  const invoiceCurrency = input.parsed.currency;
  if (invoiceCurrency !== typedCurrency) {
    expected = convertAmount(expectedInvoice, invoiceCurrency, typedCurrency, fxRate);
    conversionNote = `Invoice amounts are ${invoiceCurrency}. Compared in ${typedCurrency} using 1 USD = ${fxRate} KSH.`;
  }

  const invoiceCurrencyMatch = amountsAgree(typedAmount, expectedInvoice, invoiceCurrency);
  const convertedMatch = amountsAgree(typedAmount, expected, typedCurrency);
  if (!convertedMatch && invoiceCurrency !== typedCurrency && invoiceCurrencyMatch) {
    expected = expectedInvoice;
    conversionNote = `The typed amount matches the invoice amount in ${invoiceCurrency}. The payment currency is ${typedCurrency}.`;
  }

  const difference = roundMoney(typedAmount - expected);
  const match = convertedMatch || (invoiceCurrency !== typedCurrency && invoiceCurrencyMatch);
  const rounded = match && Math.abs(difference) > 0.009;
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
    note: `${match ? (rounded ? "The typed whole-dollar amount matches the shipping invoice rounded to a whole dollar." : "The typed amount matches the shipping invoice.") : "The typed amount does not match the shipping invoice."} ${depositBit}${multi}`.trim(),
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
