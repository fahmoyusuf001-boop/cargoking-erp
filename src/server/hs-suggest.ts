import { cache } from "react";
import { buildHsIndex, hsAlarm, type HsAlarm, type HsIndex } from "@/lib/hs-suggest";
import { loadPrevious } from "@/server/previous-values";

export const loadHsIndex = cache(async (): Promise<{ acd: Awaited<ReturnType<typeof loadPrevious>>; idf: Awaited<ReturnType<typeof loadPrevious>>; index: HsIndex }> => {
  const [acd, idf] = await Promise.all([loadPrevious("ACD"), loadPrevious("IDF")]);
  return { acd, idf, index: buildHsIndex([...acd, ...idf]) };
});

export function alarmForPrevious(index: HsIndex, row: { rowId: string; description: string; hsCode: string; importDutyPct: number | null; correctedHs: string }): HsAlarm | null {
  return hsAlarm(index, {
    description: row.description,
    hs: row.hsCode,
    duty: row.importDutyPct,
    rowId: row.rowId,
    corrected: Boolean(row.correctedHs),
  });
}
