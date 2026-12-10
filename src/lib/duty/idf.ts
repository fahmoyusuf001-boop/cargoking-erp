/** Read item lines from KRA IDF text. Freight is not on the form, so the caller still has to type it. */

const ITEM = /(?:^|\s)([A-Z]{2})\s+(\d{4,10})\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+([A-Z][A-Z0-9]{0,5})\s+(-?[\d,]+(?:\.\d+)?)\s*$/gm;

export function isIdfText(text: string) {
  const upper = text.toUpperCase();
  return upper.includes("IMPORT DECLARATION FORM") && (upper.includes("C.61") || upper.includes("NET MASS") || upper.includes("EXCHANGE RATE"));
}

export function parseIdfText(text: string) {
  if (!isIdfText(text)) return null;
  const fx = text.match(/Exchange Rate\s+([\d,.]+)/i);
  const idf = text.match(/\bNo\s+(\d{2}[A-Z]{3,8}\d{6,})/);
  const lines = [...text.matchAll(ITEM)].map((match) => ({
    origin: match[1],
    hs: match[2],
    gw: Number(match[3].replace(/,/g, "")),
    qty: Number(match[4].replace(/,/g, "")),
    unit: match[5],
    fob: Number(match[6].replace(/,/g, "")),
    desc: "",
  }));
  return { idfNo: idf?.[1] || "", fx: fx ? Number(fx[1].replace(/,/g, "")) : null, lines };
}
