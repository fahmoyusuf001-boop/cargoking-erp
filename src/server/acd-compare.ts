import { prisma } from "@/lib/prisma";
import { isoDate } from "@/lib/dates";
import { buildComparison, sameComparisonShipment, type AcdComparison, type CompareInput } from "@/lib/acd-compare";
import { hsDescriptionMismatches } from "@/server/hs-mismatch";

export type CompareSaveResult = {
  saved: number;
  skippedMismatch: number;
  skippedDuplicate: number;
  skippedDuplicates: number;
  imported: number;
  created: number;
  duplicates: { reference: string; keptReference: string }[];
  updatedComments: number;
  comments: { reference: string; comment: string }[];
};

function fromDb(row: {
  id: string;
  contentKey: string;
  recordDate: Date | null;
  consignee: string;
  clientGroup: string;
  reference: string;
  searchText: string;
  originalFobUsd: number | null;
  originalDutyKes: number | null;
  acdFobUsd: number | null;
  acdDutyKes: number | null;
  fobCutUsd: number | null;
  fobCutPct: number | null;
  dutyDiffKes: number | null;
  steep: boolean;
  flagReason: string;
  sourceLabel: string;
  estimated: boolean;
  advisory: string;
  missingDocsReason: string;
  missingDocsBy: string;
  scannerRisk: boolean;
  scannerRiskNote: string;
  checkNotes: string;
  comment: string;
  lines: {
    id: string;
    lineNo: number;
    description: string;
    hsCode: string;
    grossKg: number | null;
    originalFobUsd: number | null;
    originalFobPerKg: number | null;
    originalDutyKes: number | null;
    acdFobUsd: number | null;
    acdFobPerKg: number | null;
    acdDutyKes: number | null;
    reductionPct: number | null;
    advisory: string;
    benchmarkLow: number | null;
    benchmarkHigh: number | null;
    benchmarkSource: string;
    priceLinks: string;
  }[];
}): AcdComparison {
  return {
    ...row,
    recordDate: isoDate(row.recordDate),
    lines: [...row.lines].sort((a, b) => a.lineNo - b.lineNo),
  };
}

export async function loadComparisons(): Promise<AcdComparison[]> {
  const rows = await prisma.acdComparison.findMany({
    include: { lines: true },
    orderBy: [{ recordDate: "desc" }, { id: "asc" }],
  });
  return rows.map(fromDb);
}

export async function saveComparisons(inputs: Array<CompareInput | AcdComparison | null>): Promise<CompareSaveResult> {
  const result: CompareSaveResult = { saved: 0, imported: 0, created: 0, skippedMismatch: 0, skippedDuplicate: 0, skippedDuplicates: 0, duplicates: [], updatedComments: 0, comments: [] };
  for (const input of inputs) {
    if (!input) continue;
    const packingAudit = Boolean(("plLines" in input && input.plLines?.length) || ("comment" in input && input.comment));
    const mismatches = packingAudit ? input.lines.map(() => false) : await hsDescriptionMismatches(input.lines.map((line) => ({ description: line.description, hsCode: line.hsCode })));
    const lines = input.lines.filter((_, index) => {
      if (mismatches[index]) {
        result.skippedMismatch += 1;
        return false;
      }
      return true;
    });
    const built = buildComparison({ ...input, lines });
    if (!built) continue;
    const stored = await prisma.acdComparison.findMany({ include: { lines: true } });
    const existing = stored.find((row) => row.contentKey === built.contentKey || sameComparisonShipment(row, built));
    if (existing) {
      result.skippedDuplicate += 1;
      result.skippedDuplicates += 1;
      result.duplicates.push({ reference: built.reference, keptReference: existing.reference });
      if (existing.comment) result.comments.push({ reference: existing.reference, comment: existing.comment });
      continue;
    }
    await prisma.acdComparison.create({
      data: {
        id: built.id,
        contentKey: built.contentKey,
        recordDate: built.recordDate ? new Date(`${built.recordDate}T12:00:00.000Z`) : null,
        consignee: built.consignee,
        clientGroup: built.clientGroup,
        reference: built.reference,
        searchText: built.searchText,
        originalFobUsd: built.originalFobUsd,
        originalDutyKes: built.originalDutyKes,
        acdFobUsd: built.acdFobUsd,
        acdDutyKes: built.acdDutyKes,
        fobCutUsd: built.fobCutUsd,
        fobCutPct: built.fobCutPct,
        dutyDiffKes: built.dutyDiffKes,
        steep: built.steep,
        flagReason: built.flagReason,
        sourceLabel: built.sourceLabel,
        estimated: built.estimated,
        advisory: built.advisory,
        missingDocsReason: built.missingDocsReason,
        missingDocsBy: built.missingDocsBy,
        scannerRisk: built.scannerRisk,
        scannerRiskNote: built.scannerRiskNote,
        checkNotes: built.checkNotes,
        comment: built.comment,
        lines: {
          create: built.lines.map((line) => ({
            id: line.id,
            lineNo: line.lineNo,
            description: line.description,
            hsCode: line.hsCode,
            grossKg: line.grossKg,
            originalFobUsd: line.originalFobUsd,
            originalFobPerKg: line.originalFobPerKg,
            originalDutyKes: line.originalDutyKes,
            acdFobUsd: line.acdFobUsd,
            acdFobPerKg: line.acdFobPerKg,
            acdDutyKes: line.acdDutyKes,
            reductionPct: line.reductionPct,
            advisory: line.advisory || "",
            benchmarkLow: line.benchmarkLow ?? null,
            benchmarkHigh: line.benchmarkHigh ?? null,
            benchmarkSource: line.benchmarkSource || "",
            priceLinks: line.priceLinks || "",
          })),
        },
      },
    });
    result.saved += 1;
    result.imported += 1;
    result.created += 1;
    if (built.comment) result.comments.push({ reference: built.reference, comment: built.comment });
    try {
      const { adviseComparison } = await import("@/server/price-check");
      await adviseComparison(built.id, true);
    } catch (error) {
      console.warn("Price advisory failed.", error instanceof Error ? error.message : error);
    }
  }
  return result;
}

export async function rememberComparisons(inputs: Array<CompareInput | AcdComparison | null>): Promise<void> {
  try {
    await saveComparisons(inputs);
  } catch (error) {
    console.warn("ACD comparison auto-save failed.", error instanceof Error ? error.message : error);
  }
}
