import { prisma } from "@/lib/prisma";
import type { RegroupLine } from "@/lib/duty/packing-regroup";
import type { PreviousValueHint } from "@/lib/duty/packing-acd-rules";

export async function previousHintsForLines(lines: Pick<RegroupLine, "desc" | "hs">[]): Promise<PreviousValueHint[]> {
  const words = [...new Set(lines.flatMap((line) => line.desc.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4)))].slice(0, 8);
  const codes = [...new Set(lines.map((line) => (line.hs || "").replace(/\D/g, "").slice(0, 4)).filter(Boolean))];
  if (!words.length && !codes.length) return [];
  try {
    const rows = await prisma.previousValue.findMany({
      where: {
        valuesFlag: { not: "not_reliable" },
        OR: [
          ...codes.map((code) => ({ hsCode: { startsWith: code } })),
          ...words.map((word) => ({ description: { contains: word, mode: "insensitive" as const } })),
        ],
      },
      select: { description: true, hsCode: true, fobUsd: true, fobPerKgUsd: true, grossKg: true },
      take: 40,
      orderBy: { recordDate: "desc" },
    });
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
