export type DriverChoice = { id?: string; name: string; phone?: string | null };

export function driverQueryReady(query: string): boolean {
  return query.trim().length >= 2;
}

export function driverMatchesQuery(driver: DriverChoice, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return false;
  const name = driver.name.toLowerCase();
  const phone = (driver.phone || "").replace(/\s+/g, "");
  const phoneNeedle = needle.replace(/\s+/g, "");
  return name.includes(needle) || (phoneNeedle.length >= 2 && phone.includes(phoneNeedle));
}

export function uniqueDriverChoices(rows: DriverChoice[]): DriverChoice[] {
  const seen = new Set<string>();
  const out: DriverChoice[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    const key = `${name.toLowerCase()}|${(row.phone || "").trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: row.id, name, phone: row.phone || "" });
  }
  return out;
}
