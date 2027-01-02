/** Detect invoice / packing-list summary and footer rows so they are never imported as goods. */

const CURRENCY = /\((?:usd|us\$|\$|kes|ksh|eur|cny|rmb|gbp)\)|\b(?:usd|us\$|kes|ksh|eur|cny|rmb|gbp)\b|[$€£¥]/gi;
const INCOTERM = String.raw`(?:fob|cif|cfr|cnf|c\s*&\s*f|c\s+and\s+f)`;
const MONEY = String.raw`(?:amount|value|total|price)`;
const FOOTER_LABEL = new RegExp(
  [
    String.raw`^${INCOTERM}(?:\s+${MONEY})?$`,
    String.raw`^total\s+${INCOTERM}$`,
    String.raw`^${INCOTERM}\s+total$`,
    String.raw`^(?:commercial\s+)?invoice\s+(?:amount|total|value)$`,
    String.raw`^total\s+invoice$`,
    String.raw`^grand\s+total$`,
    String.raw`^合计$`,
    String.raw`^总计$`,
    String.raw`^net\s+total$`,
    String.raw`^total\s+(?:amount|value)$`,
    String.raw`^amount\s+total$`,
    String.raw`^say(?:\s+total)?$`,
    String.raw`^(?:add\s*:?\s*)?(?:(?:ocean|sea|air)\s+)?freight(?:\s+charges?)?$`,
    String.raw`^insurance(?:\s+charges?)?$`,
  ].join("|"),
  "i",
);
const INCOTERM_PORT = new RegExp(String.raw`^${INCOTERM}\s+(?:port\s+of\s+)?[a-z][a-z\s.'-]{0,40}$`, "i");
const GOODS_WORD =
  /\b(fabric|fib(?:er|re)|yarn|machine|machinery|parts?|goods|product|items?|packing|carton|steel|polyester|cotton|plastic|wood|paper|glass|tiles?|pipes?|coils?|rolls?|bags?|box(?:es)?|equipment|accessor(?:y|ies)|materials?|components?|spares?|tools?|motors?|pumps?|valves?|cables?|wires?|sheets?|plates?|bars?|rods?|tubes?|hoses?|belts?|filters?|bearings?|gears?|engines?|vehicles?|furniture|chairs?|lamps?|shoes?|garments?|cloth|textiles?|chemicals?|resin|pellets?|powder|paint|food|rice|sugar|tea|coffee|labels?|clips?|tags?|stickers?|documents?|elevator|panel|kit)\b/i;

export function hasValidHsCode(hs: unknown) {
  const digits = String(hs ?? "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 10;
}

export function normalizeSummaryLabel(text: unknown) {
  let label = String(text ?? "")
    .replace(/\u3000/g, " ")
    .trim();
  label = label.replace(CURRENCY, " ");
  label = label.replace(/[:：.]+$/g, "").trim();
  label = label.replace(/[,，;；]+/g, " ");
  label = label.replace(/\s+/g, " ").trim().toLowerCase();
  label = label.replace(/\s+\d[\d\s,.]*$/, "").trim();
  label = label.replace(/[:：.]+$/g, "").trim();
  return label;
}

export function isSummaryFooterRow(desc: unknown, hs?: unknown) {
  const label = normalizeSummaryLabel(desc);
  if (!label) return false;
  if (FOOTER_LABEL.test(label)) return true;
  if (hasValidHsCode(hs)) return false;
  if (!INCOTERM_PORT.test(label)) return false;
  const rest = label.replace(new RegExp(String.raw`^${INCOTERM}\s+`, "i"), "");
  return Boolean(rest) && !GOODS_WORD.test(rest);
}
