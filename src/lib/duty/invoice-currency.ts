/** Detect invoice/packing-list currency, convert to USD/KES, and check that B6 matches the invoice currency. */

export type InvoiceCurrency = "USD" | "CNY" | "EUR" | "GBP" | "AED" | "INR" | "KES" | "JPY" | "HKD";

export type CurrencyHit = {
  code: InvoiceCurrency;
  label: string;
  source: string;
};

export type SheetKesHint = {
  rate: number;
  source: string;
};

export type InvoiceCurrencyInfo = {
  code: InvoiceCurrency;
  label: string;
  iso: string;
  originalAmount: number;
  needsConfirm: boolean;
  kesHint: SheetKesHint | null;
  hits: CurrencyHit[];
};

export type ConversionQuote = {
  currency: InvoiceCurrency;
  originalAmount: number;
  sourcePerUsd: number;
  kesPerUsd: number;
  kesPerSource: number;
  fobUsd: number;
  fobKes: number;
};

const ALIASES: { code: InvoiceCurrency; label: string; iso: string; test: RegExp }[] = [
  { code: "CNY", label: "RMB (CNY)", iso: "CNY", test: /(?:\brmb\b|\bcny\b|人民币|人民币元|¥|￥|(?<![a-z])元(?![a-z]))/i },
  { code: "USD", label: "USD", iso: "USD", test: /(?:\busd\b|\bus\$|美元|美金|(?<![a-z])\$(?!\d))/i },
  { code: "EUR", label: "EUR", iso: "EUR", test: /(?:\beur\b|€|欧元)/i },
  { code: "GBP", label: "GBP", iso: "GBP", test: /(?:\bgbp\b|£|英镑)/i },
  { code: "AED", label: "AED", iso: "AED", test: /(?:\baed\b|د\.إ|dirham)/i },
  { code: "INR", label: "INR", iso: "INR", test: /(?:\binr\b|₹|卢比)/i },
  { code: "KES", label: "KES", iso: "KES", test: /(?:\bkes\b|\bksh\b|\bkshs\b|肯尼亚先令)/i },
  { code: "JPY", label: "JPY", iso: "JPY", test: /(?:\bjpy\b|日元)/i },
  { code: "HKD", label: "HKD", iso: "HKD", test: /(?:\bhkd\b|港币|港元)/i },
];

/** Plausible KES per 1 unit of the invoice currency. Used to catch 130 on a CNY invoice or 19 on a USD invoice. */
export const KES_PER_UNIT_RANGE: Record<InvoiceCurrency, { min: number; max: number; typical: number }> = {
  USD: { min: 80, max: 180, typical: 130 },
  CNY: { min: 12, max: 28, typical: 19 },
  EUR: { min: 90, max: 210, typical: 140 },
  GBP: { min: 100, max: 240, typical: 165 },
  AED: { min: 20, max: 50, typical: 35 },
  INR: { min: 0.8, max: 3.2, typical: 1.55 },
  KES: { min: 0.9, max: 1.1, typical: 1 },
  JPY: { min: 0.5, max: 1.6, typical: 0.87 },
  HKD: { min: 10, max: 24, typical: 16.6 },
};

export function currencyMeta(code: string | null | undefined) {
  const iso = normalizeCurrency(code);
  return ALIASES.find((item) => item.code === iso) || ALIASES[1];
}

export function normalizeCurrency(code: string | null | undefined): InvoiceCurrency {
  const raw = String(code || "USD").trim().toUpperCase();
  if (raw === "RMB" || raw === "YUAN" || raw === "CNH") return "CNY";
  if (raw === "KSH" || raw === "KSHS") return "KES";
  if ((ALIASES.map((item) => item.code) as string[]).includes(raw)) return raw as InvoiceCurrency;
  return "USD";
}

export function detectCurrencyInText(text: string): CurrencyHit[] {
  const blob = String(text || "");
  if (!blob.trim()) return [];
  const hits: CurrencyHit[] = [];
  for (const item of ALIASES) {
    if (item.test.test(blob)) hits.push({ code: item.code, label: item.label, source: blob.slice(0, 80) });
  }
  return hits;
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object") {
    const item = value as { result?: unknown; text?: unknown; richText?: { text?: string }[] };
    if (item.result != null) return cellText(item.result);
    if (typeof item.text === "string") return item.text;
    if (Array.isArray(item.richText)) return item.richText.map((part) => part.text || "").join("");
  }
  return String(value);
}

export function detectSheetCurrency(rows: unknown[][]): { code: InvoiceCurrency; hits: CurrencyHit[]; kesHint: SheetKesHint | null } {
  const hits: CurrencyHit[] = [];
  let kesHint: SheetKesHint | null = null;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const texts = row.map(cellText);
    const joined = texts.join(" ");
    hits.push(...detectCurrencyInText(joined));
    const rateMatch = joined.match(/(?:1\s*(?:usd|us\$|\$)\s*=\s*|kes\s*(?:\/|per)\s*(?:usd|cny|rmb)\s*[:=]?\s*|exchange\s*rate[^0-9]{0,24})(\d+(?:\.\d+)?)/i)
      || joined.match(/(\d+(?:\.\d+)?)\s*(?:kes|ksh)\s*(?:\/|per)\s*(?:usd|cny|rmb)/i);
    if (rateMatch && !kesHint) {
      const rate = Number(rateMatch[1]);
      if (rate > 0) kesHint = { rate, source: joined.slice(0, 120) };
    }
    texts.forEach((text, index) => {
      if (!/\b(?:kes|ksh)\b/i.test(text)) return;
      const neighbour = Number(String(texts[index + 1] || "").replace(/,/g, ""));
      if (!kesHint && neighbour > 1 && neighbour < 400) kesHint = { rate: neighbour, source: text };
    });
  }
  const unique = [...new Map(hits.map((hit) => [hit.code, hit])).values()];
  const nonUsd = unique.find((hit) => hit.code !== "USD" && hit.code !== "KES") || unique.find((hit) => hit.code === "KES");
  const code = nonUsd?.code || (unique.some((hit) => hit.code === "USD") ? "USD" : "USD");
  return { code, hits: unique, kesHint };
}

export function invoiceCurrencyInfo(rows: unknown[][], originalAmount: number): InvoiceCurrencyInfo {
  const detected = detectSheetCurrency(rows);
  const meta = currencyMeta(detected.code);
  return {
    code: detected.code,
    label: meta.label,
    iso: meta.iso,
    originalAmount: Math.round((originalAmount || 0) * 100) / 100,
    needsConfirm: detected.code !== "USD",
    kesHint: detected.kesHint,
    hits: detected.hits,
  };
}

export function convertInvoiceAmount(originalAmount: number, currency: InvoiceCurrency, sourcePerUsd: number, kesPerUsd: number): ConversionQuote {
  const amount = Number(originalAmount) || 0;
  const usdRate = Number(kesPerUsd) || 0;
  if (currency === "USD") {
    return {
      currency,
      originalAmount: amount,
      sourcePerUsd: 1,
      kesPerUsd: usdRate,
      kesPerSource: usdRate,
      fobUsd: amount,
      fobKes: amount * usdRate,
    };
  }
  if (currency === "KES") {
    const fobUsd = usdRate > 0 ? amount / usdRate : 0;
    return {
      currency,
      originalAmount: amount,
      sourcePerUsd: usdRate,
      kesPerUsd: usdRate,
      kesPerSource: 1,
      fobUsd,
      fobKes: amount,
    };
  }
  const perUsd = Number(sourcePerUsd) || 0;
  const fobUsd = perUsd > 0 ? amount / perUsd : 0;
  const kesPerSource = perUsd > 0 && usdRate > 0 ? usdRate / perUsd : 0;
  return {
    currency,
    originalAmount: amount,
    sourcePerUsd: perUsd,
    kesPerUsd: usdRate,
    kesPerSource,
    fobUsd,
    fobKes: amount * kesPerSource,
  };
}

export function kesRateForCurrency(currency: InvoiceCurrency, kesPerUsd: number, sourcePerUsd: number) {
  if (currency === "USD") return kesPerUsd;
  if (currency === "KES") return 1;
  if (!(sourcePerUsd > 0) || !(kesPerUsd > 0)) return 0;
  return kesPerUsd / sourcePerUsd;
}

export function rateLooksLikeUsdKes(rate: number) {
  return rate >= KES_PER_UNIT_RANGE.USD.min && rate <= KES_PER_UNIT_RANGE.USD.max;
}

export function rateLooksLikeCnyKes(rate: number) {
  return rate >= KES_PER_UNIT_RANGE.CNY.min && rate <= KES_PER_UNIT_RANGE.CNY.max;
}

export function fxPlausibilityWarning(currency: InvoiceCurrency, b6: number, kesPerUsd = 130, sourcePerUsd = 0) {
  const rate = Number(b6) || 0;
  if (!(rate > 0)) return "";
  const meta = currencyMeta(currency);
  const range = KES_PER_UNIT_RANGE[currency] || KES_PER_UNIT_RANGE.USD;
  const derived = kesRateForCurrency(currency, kesPerUsd, sourcePerUsd);
  if (currency === "CNY" && rateLooksLikeUsdKes(rate)) {
    return `B6 is ${rate}, which looks like a KES/USD rate. This invoice is in ${meta.label}, so B6 should be KES per CNY (about ${derived > 0 ? derived.toFixed(2) : range.typical}).`;
  }
  if (currency === "USD" && rateLooksLikeCnyKes(rate)) {
    return `B6 is ${rate}, which looks like a KES/CNY rate. This invoice is in USD, so B6 should be KES per USD (about ${kesPerUsd || range.typical}).`;
  }
  if (rate < range.min || rate > range.max) {
    return `B6 ${rate} is outside the plausible KES per ${meta.iso} range (${range.min}–${range.max}). Confirm the invoice currency and the exchange rate.`;
  }
  if (derived > 0 && Math.abs(rate - derived) / derived > 0.02 && currency !== "USD") {
    return `B6 ${rate} differs by more than 2% from the derived KES per ${meta.iso} rate ${derived.toFixed(4)} (KES/USD ${kesPerUsd} ÷ ${sourcePerUsd} ${meta.iso} per USD).`;
  }
  return "";
}

export function kesHintDiffers(sheetRate: number, calculatorRate: number, tolerance = 0.02) {
  if (!(sheetRate > 0) || !(calculatorRate > 0)) return false;
  return Math.abs(sheetRate - calculatorRate) / calculatorRate > tolerance;
}

export function formatMoney(amount: number, currency: string) {
  return `${currency} ${Number(amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function conversionAlertText(info: InvoiceCurrencyInfo, quote: ConversionQuote | null, kesPerUsd: number) {
  const original = formatMoney(info.originalAmount, info.code === "CNY" ? "RMB" : info.iso);
  if (info.code === "USD") return `Invoice is in USD – ${original}. KES rate used: ${kesPerUsd || "—"}.`;
  if (!quote || !(quote.sourcePerUsd > 0)) {
    return `Invoice is in ${info.label} – ${original}. Enter the conversion rate (1 USD = X ${info.iso}) and confirm it before ACD. KES rate used: ${kesPerUsd || "—"}.`;
  }
  return `Invoice is in ${info.label} – ${original}. Converted at 1 USD = ${quote.sourcePerUsd} ${info.iso} → FOB USD ${quote.fobUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. KES rate used: ${quote.kesPerUsd}. KES equivalent: ${quote.fobKes.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. B6 should be KES per ${info.iso} (${quote.kesPerSource.toFixed(4)}).`;
}

export function cifFormulaText(currency: InvoiceCurrency) {
  if (currency === "USD") {
    return "CIF (KES) = (FOB USD + freight share USD) × B6 (KES per USD). Freight in B7 stays USD.";
  }
  const iso = currencyMeta(currency).iso;
  return `CIF (KES) = FOB (${iso}) × B6 (KES per ${iso}) + freight share (USD) × KES/USD. B7 freight stays USD. MSS and specific duty stay USD × KES/USD.`;
}

export type CrossCheckFxInput = {
  sheetFx: number;
  sheetCurrency?: string;
  sheetFob: number;
  sheetDutyKes: number;
  calculatorFx: number;
  calculatorCurrency?: string;
  invoiceCurrency?: string;
  invoiceAmount?: number;
  sourcePerUsd?: number;
  kesPerUsd?: number;
};

export type CrossCheckFxFlag = {
  level: "error" | "warn" | "info";
  code: string;
  msg: string;
  sheetRate: number;
  expectedRate: number;
  differencePct: number;
  kesImpact: number;
};

export function crossCheckFxFlags(input: CrossCheckFxInput): CrossCheckFxFlag[] {
  const flags: CrossCheckFxFlag[] = [];
  const invoiceCurrency = normalizeCurrency(input.invoiceCurrency || "USD");
  const sheetCurrency = normalizeCurrency(input.sheetCurrency || input.calculatorCurrency || "USD");
  const sheetFx = Number(input.sheetFx) || 0;
  const calcFx = Number(input.calculatorFx) || 0;
  const kesPerUsd = Number(input.kesPerUsd) || (invoiceCurrency === "USD" ? calcFx : 130);
  const sourcePerUsd = Number(input.sourcePerUsd) || 0;
  const invoiceAmount = Number(input.invoiceAmount) || 0;
  const sheetFob = Number(input.sheetFob) || 0;
  const sheetDuty = Number(input.sheetDutyKes) || 0;

  const expectedB6 = invoiceCurrency === "USD"
    ? (calcFx || kesPerUsd)
    : kesRateForCurrency(invoiceCurrency, kesPerUsd, sourcePerUsd) || calcFx;

  const plausibility = fxPlausibilityWarning(invoiceCurrency !== "USD" ? invoiceCurrency : sheetCurrency, sheetFx, kesPerUsd, sourcePerUsd);
  if (plausibility) {
    const expected = expectedB6 || (invoiceCurrency === "CNY" ? 19 : 130);
    const diffPct = expected > 0 ? ((sheetFx - expected) / expected) * 100 : 0;
    const kesImpact = expected > 0 && sheetFx > 0 ? sheetDuty * (expected / sheetFx - 1) : 0;
    flags.push({
      level: "error",
      code: "fx_currency_mismatch",
      msg: `${plausibility} Rate used: ${sheetFx || "—"}. Expected rate: ${expected ? expected.toFixed(4) : "—"}. Difference: ${diffPct.toFixed(1)}%. KES impact on duty: ${kesImpact >= 0 ? "+" : ""}${kesImpact.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
      sheetRate: sheetFx,
      expectedRate: expected,
      differencePct: diffPct,
      kesImpact,
    });
  }

  if (invoiceCurrency !== "USD" && invoiceAmount > 0 && sheetFob > 0) {
    const treatedAsUsd = Math.abs(sheetFob - invoiceAmount) / invoiceAmount <= 0.02;
    const convertedUsd = sourcePerUsd > 0 ? invoiceAmount / sourcePerUsd : 0;
    const looksConverted = convertedUsd > 0 && Math.abs(sheetFob - convertedUsd) / convertedUsd <= 0.05;
    const looksOriginalWithKesCny = invoiceCurrency !== "USD" && Math.abs(sheetFob - invoiceAmount) / invoiceAmount <= 0.02 && rateLooksLikeCnyKes(sheetFx);
    if (treatedAsUsd && !looksOriginalWithKesCny && (rateLooksLikeUsdKes(sheetFx) || sheetCurrency === "USD")) {
      const expectedUsd = convertedUsd || invoiceAmount;
      const ratio = expectedUsd > 0 ? sheetFob / expectedUsd : sourcePerUsd || 7;
      const kesImpact = sheetDuty * (1 / Math.max(ratio, 1) - 1);
      flags.push({
        level: "error",
        code: "invoice_currency_as_usd",
        msg: `Invoice is in ${currencyMeta(invoiceCurrency).label} ${invoiceAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, but the ACD sheet FOB is ${sheetFob.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} with B6 ${sheetFx}. The invoice currency was treated as USD without conversion. Rate used: ${sheetFx}. Expected: convert at 1 USD = ${sourcePerUsd || "X"} ${invoiceCurrency} then KES/USD ${kesPerUsd}, or keep FOB in ${invoiceCurrency} and set B6 to KES per ${invoiceCurrency}. Difference: ${((ratio - 1) * 100).toFixed(1)}%. KES impact on duty: about ${kesImpact.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
        sheetRate: sheetFx,
        expectedRate: expectedB6 || kesPerUsd,
        differencePct: (ratio - 1) * 100,
        kesImpact,
      });
    } else if (convertedUsd > 0 && !looksConverted && !treatedAsUsd) {
      flags.push({
        level: "warn",
        code: "invoice_fob_mismatch",
        msg: `Original invoice amount ${formatMoney(invoiceAmount, invoiceCurrency)} does not match ACD FOB ${sheetFob.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} after conversion at 1 USD = ${sourcePerUsd} ${invoiceCurrency}.`,
        sheetRate: sheetFx,
        expectedRate: expectedB6 || kesPerUsd,
        differencePct: convertedUsd ? ((sheetFob - convertedUsd) / convertedUsd) * 100 : 0,
        kesImpact: 0,
      });
    }
  }

  if (sheetFx > 0 && calcFx > 0 && Math.abs(sheetFx - calcFx) / calcFx > 0.02) {
    const diffPct = ((sheetFx - calcFx) / calcFx) * 100;
    const kesImpact = sheetDuty * (calcFx / sheetFx - 1);
    flags.push({
      level: "warn",
      code: "fx_stale_or_wrong",
      msg: `Exchange rate on the ACD sheet is ${sheetFx}; the calculator's current rate is ${Number(calcFx).toFixed(4)}. Difference: ${diffPct.toFixed(1)}%. KES impact on duty: ${kesImpact >= 0 ? "+" : ""}${kesImpact.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
      sheetRate: sheetFx,
      expectedRate: calcFx,
      differencePct: diffPct,
      kesImpact,
    });
  }

  return flags;
}

export function usdFobForPastValue(fob: number, currency: InvoiceCurrency, sourcePerUsd: number) {
  if (currency === "USD") return fob;
  if (!(sourcePerUsd > 0)) return 0;
  if (currency === "KES") return fob / sourcePerUsd;
  return fob / sourcePerUsd;
}
