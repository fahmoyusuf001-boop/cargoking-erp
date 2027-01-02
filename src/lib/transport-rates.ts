import { cityKey, displayCity } from "@/lib/transport";

export const TRANSPORT_TYPES = ["NORMAL", "OPEN_TOP", "FLAT_RACK", "OOG", "DG", "REEFER"] as const;
export type TransportType = (typeof TRANSPORT_TYPES)[number];

export const TRANSPORT_TYPE_LABEL: Record<TransportType, string> = {
  NORMAL: "NORMAL",
  OPEN_TOP: "OPEN TOP",
  FLAT_RACK: "FLAT RACK",
  OOG: "OOG",
  DG: "DG",
  REEFER: "REEFER",
};

export const OPEN_TOP_ADJUSTMENT = "OPEN TOP TRANSPORT ADJUSTMENT";

export type TransportRateRow = {
  containerType: string;
  destinationKey: string;
  destination: string;
  amountKes: number;
  permitKes: number;
};

export type TransportContainer = {
  transportType?: string | null;
  containerType?: string | null;
  dg?: boolean | null;
  size?: string | null;
};

export function parseTransportType(value: string | null | undefined): TransportType | null {
  const key = (value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!key) return null;
  if (key === "NORMAL" || key === "GENERAL" || key === "HIGH_CUBE" || key === "GP" || key === "HC") return "NORMAL";
  if (key === "OPEN_TOP" || key === "OT" || key === "OPENTOP") return "OPEN_TOP";
  if (key === "FLAT_RACK" || key === "FR" || key === "FLAT") return "FLAT_RACK";
  if (key === "OOG" || key === "OVERSIZE" || key === "OVER_SIZE") return "OOG";
  if (key === "DG" || key === "DANGEROUS") return "DG";
  if (key === "REEFER" || key === "RF") return "REEFER";
  return TRANSPORT_TYPES.includes(key as TransportType) ? (key as TransportType) : null;
}

/** ISO size/type codes such as 45U1, 42P3, 22R1. */
export function transportTypeFromIso(value: string | null | undefined): TransportType | null {
  const code = (value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const match = code.match(/^\d{2}([A-Z])[A-Z0-9]$/);
  if (!match) return null;
  if (match[1] === "U") return "OPEN_TOP";
  if (match[1] === "P") return "FLAT_RACK";
  if (match[1] === "R") return "REEFER";
  return null;
}

export function transportTypeFromStored(container: TransportContainer): TransportType {
  const explicit = parseTransportType(container.transportType);
  if (explicit && explicit !== "NORMAL") return explicit;
  if (container.dg) return "DG";
  const fromKind = parseTransportType(container.containerType);
  if (fromKind && fromKind !== "NORMAL") return fromKind;
  const fromIso = transportTypeFromIso(container.containerType) || transportTypeFromIso(container.size);
  if (fromIso) return fromIso;
  return explicit || "NORMAL";
}

export function equipmentHint(input: { description?: string | null; sizes?: (string | null | undefined)[]; types?: (string | null | undefined)[] }): string | null {
  const text = [input.description || "", ...(input.sizes || []), ...(input.types || [])].join(" ").toUpperCase();
  if (/\bOPEN[\s-]?TOP\b/.test(text) || /\bOT\b/.test(text) || /\b\d{2}U[A-Z0-9]\b/.test(text)) return "OPEN TOP";
  if (/\bFLAT[\s-]?RACK\b/.test(text) || /\bFR\b/.test(text) || /\b\d{2}P[A-Z0-9]\b/.test(text)) return "FLAT RACK";
  if (/\bOOG\b/.test(text) || /\bOVER[\s-]?SIZE\b/.test(text)) return "OOG";
  return null;
}

export function rateCardAmount(rates: TransportRateRow[], containerType: string, destination: string): number | null {
  const type = parseTransportType(containerType) || "NORMAL";
  const key = cityKey(destination);
  const row = rates.find((rate) => rate.containerType === type && rate.destinationKey === key);
  if (!row) return null;
  return Math.round((Number(row.amountKes) + Number(row.permitKes || 0)) * 100) / 100;
}

export type TransportQuote = {
  blocked: string | null;
  total: number;
  perContainer: number | null;
  label: string;
  lines: { type: TransportType; count: number; rate: number }[];
};

export function quoteTransport(input: {
  containers: TransportContainer[];
  destination: string;
  rates: TransportRateRow[];
}): TransportQuote {
  const destination = displayCity(input.destination || "NAIROBI").toUpperCase() || "NAIROBI";
  const groups = new Map<TransportType, number>();
  for (const container of input.containers.length ? input.containers : [{ transportType: "NORMAL" }]) {
    const type = transportTypeFromStored(container);
    groups.set(type, (groups.get(type) || 0) + 1);
  }
  const lines: TransportQuote["lines"] = [];
  for (const [type, count] of groups) {
    const rate = rateCardAmount(input.rates, type, destination);
    if (rate == null) {
      if (type !== "NORMAL") {
        return {
          blocked: `No transport rate for ${TRANSPORT_TYPE_LABEL[type]} to ${destination}. An admin must set the rate card before this statement can be billed.`,
          total: 0,
          perContainer: null,
          label: "TRANSPORTATION",
          lines: [],
        };
      }
      return {
        blocked: `No transport rate for NORMAL to ${destination}. An admin must set the rate card before this statement can be billed.`,
        total: 0,
        perContainer: null,
        label: "TRANSPORTATION",
        lines: [],
      };
    }
    lines.push({ type, count, rate });
  }
  const total = lines.reduce((sum, line) => sum + line.count * line.rate, 0);
  const count = lines.reduce((sum, line) => sum + line.count, 0);
  const same = lines.length === 1;
  const label = same
    ? `TRANSPORTATION (${lines[0].count} × KSH ${lines[0].rate.toLocaleString("en-KE")} ${TRANSPORT_TYPE_LABEL[lines[0].type]} — ${destination})`
    : `TRANSPORTATION (${lines.map((line) => `${line.count} × KSH ${line.rate.toLocaleString("en-KE")} ${TRANSPORT_TYPE_LABEL[line.type]}`).join(" + ")} — ${destination})`;
  return {
    blocked: null,
    total,
    perContainer: count ? Math.round((total / count) * 100) / 100 : null,
    label,
    lines,
  };
}

export function specialCargoLabel(container: TransportContainer & { dangerousCargo?: boolean | null }): string | null {
  const type = transportTypeFromStored(container);
  if (type !== "NORMAL") return TRANSPORT_TYPE_LABEL[type];
  if (container.dg || container.dangerousCargo) return "DG";
  return null;
}

export function specialCargoCounts(rows: { label: string }[]): { openTop: number; dg: number; text: string } {
  const openTop = rows.filter((row) => row.label === "OPEN TOP").length;
  const dg = rows.filter((row) => row.label === "DG").length;
  return { openTop, dg, text: `Special cargo: ${openTop} Open Top, ${dg} Dangerous (DG)` };
}

export function underRateCard(entered: number, quoted: number | null): boolean {
  if (quoted == null || !(quoted > 0)) return false;
  return Math.round(entered * 100) < Math.round(quoted * 100);
}
