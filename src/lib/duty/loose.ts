/** Loose cargo costing. Chargeable quantity is the higher of gross tonnes and CBM. */

export type LooseLine = { desc?: string; type?: "Machinery" | "Loose Package"; units?: number | null; gw?: number | null; cbm?: number | null; l?: number | null; w?: number | null; h?: number | null; override?: number | null };

const VAT = 0.16;
const CHARGES = {
  wharfage: { label: "Port – Wharfage (KPA)", rate: 8.3, cur: "USD", vat: true },
  shore: { label: "Port – Shore handling (KPA)", rate: 9, cur: "USD", vat: true },
  shipping: { label: "Shipping charges", rate: 150, cur: "USD", vat: false },
  agencyLoose: { label: "Agency / urgency – loose packages", rate: 350, cur: "KES", vat: false },
  agencyMach: { label: "Agency – movable machinery", rate: 30000, cur: "KES", vat: false },
};

const TIERS = [
  { tier: "T1", w: 4, h: 4, lFrom: 0, lTo: 13, tFrom: 0, tTo: 33, rate: 250000 },
  { tier: "T2", w: 4, h: 4, lFrom: 0, lTo: 13, tFrom: 33, tTo: 45, rate: 500000 },
  { tier: "T3", w: 4, h: 4, lFrom: 13, lTo: 19, tFrom: 33, tTo: 45, rate: 600000 },
  { tier: "T4", w: 4, h: 4, lFrom: 13, lTo: 19, tFrom: 50, tTo: 9999, rate: 950000 },
];

function n(value: number | null | undefined) {
  return value == null || Number.isNaN(value) ? null : value;
}

function tierFor(w: number, h: number, l: number, tonnesEach: number) {
  return TIERS.find((tier) => w < tier.w && h < tier.h && tier.lFrom <= l && l < tier.lTo && tier.tFrom <= tonnesEach && tonnesEach < tier.tTo) || null;
}

export function calcLoose(input: { fx: number; lines: LooseLine[]; facilitation?: number }) {
  const fx = input.fx || 0;
  const lines = input.lines.map((line, index) => {
    const units = n(line.units);
    const gw = n(line.gw);
    const cbm = n(line.cbm);
    const type = line.type === "Machinery" ? "Machinery" : "Loose Package";
    const tonnes = gw == null ? 0 : gw / 1000;
    const chargeable = Math.max(tonnes, cbm || 0);
    let flag = "";
    let transport = 0;
    let tier = "";
    if (type === "Machinery") {
      const length = n(line.l);
      const width = n(line.w);
      const height = n(line.h);
      if (!units || !gw || length == null || width == null || height == null) flag = "MISSING units/weight/L/W/H";
      else {
        const found = tierFor(width, height, length, tonnes / Math.max(1, units));
        tier = found?.tier || "NOT COVERED";
        flag = found ? `OK – ${found.tier}` : "NOT COVERED – CONFIRM RATE";
        transport = line.override ? line.override * units : (found?.rate || 0) * units;
      }
    }
    return { index, type, tonnes, chargeable, tier, transport, flag };
  });
  const used = lines.filter((line) => line.chargeable || line.type);
  const totalFt = used.reduce((sum, line) => sum + line.chargeable, 0);
  const looseFt = used.filter((line) => line.type === "Loose Package").reduce((sum, line) => sum + line.chargeable, 0);
  const machUnits = input.lines.reduce((sum, line, index) => sum + (lines[index].type === "Machinery" ? line.units || 0 : 0), 0);
  const row = (key: keyof typeof CHARGES, qty: number) => {
    const charge = CHARGES[key];
    const kes = charge.cur === "USD" ? qty * charge.rate * fx : qty * charge.rate;
    const vatKes = charge.vat ? kes * VAT : 0;
    return { key, name: charge.label, usd: fx ? kes / fx : 0, kes, vat: charge.vat, vatKes, total: kes + vatKes };
  };
  const summary = [
    row("wharfage", totalFt),
    row("shore", totalFt),
    row("shipping", totalFt > 0 ? 1 : 0),
    row("agencyLoose", looseFt),
    row("agencyMach", machUnits),
    { key: "idf", name: "IDF + RDL (always on, 4.5% when a customs value is calculated on the duty screen)", usd: 0, kes: 0, vat: false, vatKes: 0, total: 0 },
  ];
  const machTransport = lines.reduce((sum, line) => sum + line.transport, 0);
  summary.push({ key: "transport", name: "Transport – movable machinery", usd: fx ? machTransport / fx : 0, kes: machTransport, vat: true, vatKes: machTransport * VAT, total: machTransport * 1.16 });
  if (input.facilitation) summary.push({ key: "facilitation", name: "Facilitation", usd: fx ? input.facilitation / fx : 0, kes: input.facilitation, vat: false, vatKes: 0, total: input.facilitation });
  const grandKes = summary.reduce((sum, item) => sum + item.total, 0);
  return { lines, summary, grandKes, grandUsd: fx ? grandKes / fx : 0 };
}
