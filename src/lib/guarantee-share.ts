import { blLastDigits, displayBlNumber, fieldConsigneeName } from "@/lib/field-loading";

function safeText(value: string): string {
  return value.toUpperCase().replace(/[\/\\:*?"<>|]/g, "").replace(/\s+/g, " ").trim();
}

function firstWord(consignee: string | null | undefined): string {
  const name = fieldConsigneeName(consignee);
  if (!name || name === "—") return "";
  return safeText(name).split(" ")[0] || "";
}

function plateToken(plate: string | null | undefined): string {
  const cleaned = safeText(plate || "").replace(/\s+/g, "");
  return !cleaned || cleaned === "—" ? "" : cleaned;
}

function guaranteeToken(guaranteeNumber: string | null | undefined, blNumber: string | null | undefined): string {
  const numbered = safeText(guaranteeNumber || "").replace(/\s+/g, "");
  if (numbered) return numbered;
  return safeText(displayBlNumber(blNumber)).replace(/\s+/g, "");
}

/** Share/download name: ECOMETAL 766 GUARANTEE 140602900766 - KAB123A. Plate is omitted when empty. */
export function guaranteeShareFileName(input: {
  consignee?: string | null;
  blNumber?: string | null;
  guaranteeNumber?: string | null;
  truckPlate?: string | null;
}): string {
  const word = firstWord(input.consignee);
  const digits = blLastDigits(input.blNumber);
  const guarantee = guaranteeToken(input.guaranteeNumber, input.blNumber);
  const plate = plateToken(input.truckPlate);
  const stem = [word, digits, "GUARANTEE", guarantee].filter(Boolean).join(" ");
  const named = plate ? `${stem} - ${plate}` : stem;
  return `${named || "GUARANTEE"}.pdf`;
}
