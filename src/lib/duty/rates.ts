import seed from "./current-rates-seed.json";

type RateEntry = {
  id: string;
  hs: string[];
  desc?: string;
  duty?: number;
  spec?: number;
  exc_rate?: number;
  exc_amt?: number;
  basis?: string;
  vat?: number;
  source?: string;
  note?: string;
  effective?: string;
  expires?: string;
  exclude?: string[];
  only_if_cet?: number;
};

const entries = (seed as { entries: RateEntry[] }).entries;

function digits(hs: string) {
  return hs.replace(/\D/g, "").slice(0, 8);
}

export function lookupCurrentRate(hs: string, today = "2026-12-10") {
  const code = digits(hs);
  if (code.length < 4) return null;
  const best: Record<string, { length: number; entry: RateEntry }> = {};
  for (const entry of entries) {
    if ((entry.effective && entry.effective > today) || (entry.expires && entry.expires < today)) continue;
    if ((entry.exclude || []).some((item) => code.startsWith(item))) continue;
    for (const prefix of entry.hs || []) {
      if (!code.startsWith(prefix)) continue;
      const groups: [string, string][] = [["duty", "duty"], ["exc", "exc_rate"], ["vat", "vat"]];
      for (const [group, key] of groups) {
        if (key in entry && (!best[group] || prefix.length > best[group].length)) best[group] = { length: prefix.length, entry };
      }
    }
  }
  if (!Object.keys(best).length) return null;
  const duty = best.duty?.entry;
  const exc = best.exc?.entry;
  const vat = best.vat?.entry;
  return {
    duty: duty?.duty,
    spec: duty?.spec,
    excRate: exc?.exc_rate,
    excAmt: exc?.exc_amt,
    vat: vat?.vat ?? duty?.vat ?? exc?.vat,
    desc: [duty?.desc, exc?.desc].filter(Boolean).join(" / "),
    note: [duty?.note, exc?.note].filter(Boolean).join(" "),
  };
}
