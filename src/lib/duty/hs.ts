/** Customs Desk HS rules. These suggest a code and a rate. They do not overwrite a typed freight or a finished sheet. */

export type HsAdvice = { level: "error" | "warn" | "ok"; text: string; hs?: string; duty?: number; spec?: number; excRate?: number; vat?: number };

const DIGITS = (value: string) => value.replace(/\D/g, "");

export function icmsCode(hs: string): string {
  const digits = DIGITS(hs);
  if (digits.length >= 10) return digits.slice(0, 10);
  if (digits.length >= 8) return `${digits.slice(0, 8)}00`;
  return digits;
}

export function hsAdvice(input: { desc?: string; hs?: string; heightMm?: number | null }): HsAdvice[] {
  const desc = (input.desc || "").toLowerCase();
  const digits = DIGITS(input.hs || "");
  const notes: HsAdvice[] = [];
  if (digits.length === 8) notes.push({ level: "ok", text: `iCMS code ${icmsCode(digits)} (the 8-digit line plus 00).`, hs: icmsCode(digits) });
  if (digits.length === 10 && !digits.endsWith("00")) notes.push({ level: "warn", text: `iCMS expects the 8-digit line plus 00. ${digits} does not end in 00.` });

  const prefab = /prefab|pre-fab|prefabricated|modular (building|unit|house)/.test(desc);
  if (prefab || digits.startsWith("9406")) {
    if (digits === "94060090" || digits === "9406900090") notes.push({ level: "error", text: "94060090 and 9406900090 are not valid. Use 9406909000, or 9406209000 for a steel modular unit." });
    const steel = /steel/.test(desc);
    const code = steel ? "9406209000" : "9406909000";
    notes.push({ level: "warn", text: `${steel ? "Steel modular unit" : "Prefab building"}: ${code} at 35% or USD 350 per tonne, plus VAT.`, hs: code, duty: 0.35, spec: 350, vat: 0.16 });
  }

  const flange = /\bflanges?\b/.test(desc);
  const coupler = /coupler|rebar coupler/.test(desc);
  if (coupler) notes.push({ level: "ok", text: "Rebar couplers stay on 7307.92. They are not flanges.", hs: "73079200" });
  else if (flange) {
    const stainless = /stainless/.test(desc);
    const code = stainless ? "73072100" : "73079100";
    notes.push({ level: "warn", text: `${stainless ? "Stainless" : "Steel"} flanges: ${code.slice(0, 4)}.${code.slice(4, 6)} at 25%, plus VAT. Keep them off 7307.92.`, hs: code, duty: 0.25, vat: 0.16 });
  }

  const section = /\b(h-?beam|i-?beam|u-?beam|h\/i\/u|sections?)\b/.test(desc) || /7216/.test(digits);
  if (section && /h|i|u|section|beam/i.test(desc)) {
    if (input.heightMm == null || Number.isNaN(input.heightMm)) notes.push({ level: "error", text: "H/I/U section height is required. 300 mm or more is 0%. Under 300 mm is 35% or USD 350 per tonne." });
    else if (input.heightMm >= 300) notes.push({ level: "ok", text: "H/I/U section 300 mm or more: 0% import duty, plus VAT.", duty: 0, spec: 0, vat: 0.16 });
    else notes.push({ level: "warn", text: "H/I/U section under 300 mm: 35% or USD 350 per tonne, plus VAT.", duty: 0.35, spec: 350, vat: 0.16 });
  }

  if (digits.startsWith("9401") || digits.startsWith("9403")) {
    notes.push({ level: "ok", text: "Furniture 9401/9403: 45% import duty, 30% excise, plus VAT.", duty: 0.45, excRate: 0.3, vat: 0.16 });
  }
  return notes;
}

export type LooseCargoKind = "used-machinery" | "hrc" | "galvanised" | "billets" | "other";

export function looseDutyPreset(kind: LooseCargoKind): { duty: number | null; spec: number | null; note: string } {
  if (kind === "used-machinery") return { duty: 0, spec: 829, note: "Used machinery: USD 0.829/kg (USD 829 per tonne) at 0% plus VAT. IDF + RDL stays on." };
  if (kind === "hrc") return { duty: 0, spec: null, note: "HRC: 0% plus VAT. IDF + RDL stays on." };
  if (kind === "galvanised") return { duty: 0.35, spec: 300, note: "Galvanised coils: 35% or USD 300 per tonne, plus VAT. IDF + RDL stays on." };
  return { duty: null, spec: null, note: kind === "billets" ? "Billets: no default rate. Type the duty. IDF + RDL stays on." : "Type the duty. IDF + RDL stays on." };
}
