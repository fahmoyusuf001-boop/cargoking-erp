import { fuelContainerKey, looseBlKey } from "../src/lib/fuel-records";

type ContainerRow = { id?: string; number: string };
type BlRow = { id?: string; blNumber: string; cargoType?: string | null };

function sqlText(query: unknown): string {
  if (Array.isArray(query)) return query.join("?");
  if (query && typeof query === "object" && "strings" in query) return ((query as { strings: string[] }).strings || []).join("?");
  return String(query ?? "");
}

function boundNeedle(values: unknown[]): string {
  return String(values[0] ?? "").replace(/\\([\\%_])/g, "$1").replace(/%/g, "");
}

function rowId(row: { id?: string }, fallback: string): string {
  return row.id || fallback;
}

/** Drive fuel ERP lookups from the same in-memory rows the Prisma findMany mocks already return. */
export function fuelLookupQueryRaw(
  containers: () => Promise<ContainerRow[]> | ContainerRow[],
  bills: () => Promise<BlRow[]> | BlRow[],
) {
  return async (query: unknown, ...values: unknown[]) => {
    const sql = sqlText(query);
    const needle = boundNeedle(values);
    const like = sql.includes("LIKE");
    if (sql.includes("BillOfLading")) {
      const rows = (await bills()).filter((row) => !row.cargoType || row.cargoType === "LOOSE");
      const matched = rows
        .filter((row) => {
          const key = looseBlKey(row.blNumber);
          return like ? key.includes(needle) : key === needle;
        })
        .sort((a, b) => a.blNumber.localeCompare(b.blNumber));
      return (like ? matched.slice(0, 8) : matched.slice(0, 1)).map((row, index) => ({ id: rowId(row, `bl-${index}-${row.blNumber}`) }));
    }
    const rows = await containers();
    const matched = rows
      .filter((row) => {
        const key = fuelContainerKey(row.number);
        return like ? key.includes(needle) : key === needle;
      })
      .sort((a, b) => a.number.localeCompare(b.number));
    return (like ? matched.slice(0, 8) : matched.slice(0, 1)).map((row, index) => ({ id: rowId(row, `box-${index}-${row.number}`) }));
  };
}

export function fuelLookupSql(calls: unknown[][]): string {
  return calls.map((call) => sqlText(call[0])).join("\n");
}
