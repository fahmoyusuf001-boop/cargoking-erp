import { spareDisplayName, spareFitsFromInput, type SpareFits } from "@/lib/spares-catalog";

export const SPARE_IMPORT_HEADERS = [
  "Code",
  "Category",
  "Fits",
  "Part type",
  "Position",
  "Make/model",
  "Spec",
  "Unit",
  "Amount (KES)",
  "As written on list",
] as const;

export type SpareImportAmountMode = "COST" | "SELL";

export type SpareImportDraft = {
  rowNumber: number;
  code: string;
  category: string;
  fits: string;
  partType: string;
  position: string;
  makeModel: string;
  sizeSpec: string;
  unit: string;
  amount: string;
  alias: string;
};

export type SpareImportPreviewRow = SpareImportDraft & {
  fitsValue: SpareFits | "BOTH";
  displayName: string;
  assignedCode: string;
  amountKes: number | null;
  errors: string[];
  notes: string[];
  skip: boolean;
};

const HEADER_ALIASES: Record<string, keyof SpareImportDraft> = {
  code: "code",
  category: "category",
  "category prefix": "category",
  "category prefix or name": "category",
  fits: "fits",
  "part type": "partType",
  parttype: "partType",
  position: "position",
  "make/model": "makeModel",
  "make model": "makeModel",
  makemodel: "makeModel",
  spec: "sizeSpec",
  size: "sizeSpec",
  "size/spec": "sizeSpec",
  unit: "unit",
  amount: "amount",
  "amount (kes)": "amount",
  "amount kes": "amount",
  alias: "alias",
  aliases: "alias",
  "as written on list": "alias",
  "as written": "alias",
};

export function spareImportHeaderKey(value: string): keyof SpareImportDraft | null {
  return HEADER_ALIASES[value.trim().toLowerCase()] || null;
}

export function spareImportAmountMode(value: string): SpareImportAmountMode {
  return value.trim().toUpperCase() === "SELL" || value.trim().toUpperCase() === "SELLING" ? "SELL" : "COST";
}

export function parseSpareImportAmount(value: string): number | null {
  const clean = value.replace(/,/g, "").trim();
  if (!clean) return null;
  const amount = Math.round(Number(clean));
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

export function spareImportDisplayName(row: Pick<SpareImportDraft, "partType" | "position" | "makeModel" | "sizeSpec">): string {
  return spareDisplayName({
    partType: row.partType,
    position: row.position,
    makeModel: row.makeModel,
    sizeSpec: row.sizeSpec,
  });
}

export function spareImportFits(value: string): SpareFits | null {
  return spareFitsFromInput(value);
}
