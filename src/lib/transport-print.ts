export function tripIdsFromQuery(value: string | null | undefined): string[] {
  return [...new Set((value || "").split(",").map((item) => item.trim()).filter(Boolean))];
}

/** Keep the filtered list when nothing is selected. Otherwise keep only the selected trip ids, in list order. */
export function rowsForTripPrint<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  if (!ids.length) return rows;
  const wanted = new Set(ids);
  return rows.filter((row) => wanted.has(row.id));
}

export function tripPrintTotals(rows: { base: number; extra: number; fuel: number; mileage?: number; net: number }[]) {
  const totals = { trips: 0, base: 0, extra: 0, fuel: 0, mileage: 0, net: 0 };
  for (const row of rows) {
    totals.trips += 1;
    totals.base += row.base;
    totals.extra += row.extra;
    totals.fuel += row.fuel;
    totals.mileage += row.mileage || 0;
    totals.net += row.net;
  }
  return totals;
}

export function tripPrintLabel(selectedCount: number): string {
  return selectedCount > 0 ? `Print Selected (${selectedCount})` : "Print PDF";
}

export function tripPrintHref(base: string, ids: string[]): string {
  const url = new URL(base, "http://local");
  if (ids.length) url.searchParams.set("ids", ids.join(","));
  else url.searchParams.delete("ids");
  return `${url.pathname}?${url.searchParams.toString()}`;
}
