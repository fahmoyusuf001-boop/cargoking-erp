export const SPARE_FITS = ["PRIME_MOVER", "TRAILER", "BOTH"] as const;
export type SpareFits = (typeof SPARE_FITS)[number];

export const SPARE_POSITIONS = ["Front", "Rear", "Left", "Right", "Inner", "Outer", "Upper", "Lower"] as const;

export const SPARE_CATEGORY_SEED = [
  { id: "sparecat_flt", name: "Filters", prefix: "FLT", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_brk", name: "Brakes", prefix: "BRK", defaultFits: "BOTH" },
  { id: "sparecat_eng", name: "Engine", prefix: "ENG", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_elc", name: "Electrical & lights", prefix: "ELC", defaultFits: "BOTH" },
  { id: "sparecat_tyr", name: "Tyres & wheels", prefix: "TYR", defaultFits: "BOTH" },
  { id: "sparecat_lub", name: "Lubricants & fluids", prefix: "LUB", defaultFits: "BOTH" },
  { id: "sparecat_gen", name: "General", prefix: "GEN", defaultFits: "BOTH" },
  { id: "sparecat_fst", name: "Bolts, wheel studs, pins & washers", prefix: "FST", defaultFits: "BOTH" },
  { id: "sparecat_hos", name: "Hoses, pipes & fittings", prefix: "HOS", defaultFits: "BOTH" },
  { id: "sparecat_air", name: "Air system", prefix: "AIR", defaultFits: "BOTH" },
  { id: "sparecat_sus", name: "Suspension (air bags, shocks, bushes, arms, springs)", prefix: "SUS", defaultFits: "BOTH" },
  { id: "sparecat_brg", name: "Bearings, seals & gaskets", prefix: "BRG", defaultFits: "BOTH" },
  { id: "sparecat_con", name: "Workshop consumables & tools", prefix: "CON", defaultFits: "BOTH" },
  { id: "sparecat_axl", name: "Axles, differential & hubs", prefix: "AXL", defaultFits: "BOTH" },
  { id: "sparecat_clt", name: "Clutch & gearbox", prefix: "CLT", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_col", name: "Cooling", prefix: "COL", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_bat", name: "Batteries", prefix: "BAT", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_cab", name: "Cab & body", prefix: "CAB", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_str", name: "Steering", prefix: "STR", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_fue", name: "Fuel system", prefix: "FUE", defaultFits: "PRIME_MOVER" },
  { id: "sparecat_trl", name: "Trailer twist locks, landing legs & cargo securing", prefix: "TRL", defaultFits: "TRAILER" },
] as const;

export type SparePartTypeSeed = { name: string; aliases?: string[] };

export const SPARE_PART_TYPE_SEED: Record<string, SparePartTypeSeed[]> = {
  FST: [{ name: "Wheel stud" }, { name: "Bolt" }, { name: "Nut" }, { name: "Washer" }, { name: "Pin" }],
  LUB: [{ name: "Engine oil" }, { name: "ATF" }, { name: "Gear/diff oil" }, { name: "Grease" }],
  HOS: [{ name: "Union" }, { name: "Connector" }, { name: "Clip" }, { name: "Pipe" }, { name: "Hose" }],
  ELC: [{ name: "Bulb" }, { name: "Light" }, { name: "Reflector" }, { name: "Wire" }, { name: "Cable" }, { name: "Terminal" }, { name: "Sensor" }, { name: "Switch" }],
  FLT: [{ name: "Diesel filter" }, { name: "Oil filter" }, { name: "Air cleaner" }],
  AIR: [{ name: "Air valve" }, { name: "Air dryer" }, { name: "Compressor" }],
  BRG: [{ name: "Seal" }, { name: "Gasket" }, { name: "Bearing" }],
  SUS: [{ name: "Air bag" }, { name: "Bush" }, { name: "Control arm / V-arm" }, { name: "Shock absorber" }, { name: "Equalizer" }, { name: "Leaf spring" }],
  CON: [{ name: "Silicone" }, { name: "Glue" }, { name: "WD-40" }, { name: "Tape" }, { name: "Cable tie" }],
  ENG: [{ name: "Fan belt" }, { name: "Tensioner" }],
  BRK: [{ name: "Brake booster" }, { name: "Brake return spring" }, { name: "Brake pad" }, { name: "Brake lining" }],
  AXL: [{ name: "Hub" }, { name: "Wheel cap" }, { name: "Dust cover" }, { name: "Differential", aliases: ["diff"] }],
  CLT: [{ name: "Clutch plate" }, { name: "Pressure plate" }],
  COL: [{ name: "Radiator" }, { name: "Water pump" }, { name: "Intercooler" }],
  BAT: [{ name: "Battery" }],
  CAB: [{ name: "Mirror" }, { name: "Wiper" }],
  STR: [{ name: "Tie rod" }],
  FUE: [{ name: "Injector" }, { name: "Nozzle" }],
  TRL: [{ name: "Twist lock" }, { name: "Landing leg", aliases: ["mguu"] }, { name: "Chain" }],
  TYR: [{ name: "Tyre" }, { name: "Tube" }, { name: "Rim" }],
  GEN: [],
};

export function sparePartTypeAliases(prefix: string, partType: string): string[] {
  const types = SPARE_PART_TYPE_SEED[prefix.trim().toUpperCase()] || [];
  const found = types.find((item) => item.name.toLowerCase() === partType.trim().toLowerCase());
  return found?.aliases ? [...found.aliases] : [];
}

export function isSpareFits(value: string): value is SpareFits {
  return (SPARE_FITS as readonly string[]).includes(value);
}

export function spareFitsFromInput(value: string): SpareFits | null {
  const raw = value.trim().toUpperCase();
  if (!raw || raw === "B" || raw === "BOTH") return "BOTH";
  if (raw === "P" || raw === "PRIME_MOVER" || raw === "PRIME MOVER") return "PRIME_MOVER";
  if (raw === "T" || raw === "TRAILER") return "TRAILER";
  return null;
}

export function spareFitsLetter(fits: string): "P" | "T" | "B" {
  if (fits === "PRIME_MOVER") return "P";
  if (fits === "TRAILER") return "T";
  return "B";
}

export function spareFitsLabel(fits: string): string {
  if (fits === "PRIME_MOVER") return "Prime mover";
  if (fits === "TRAILER") return "Trailer";
  return "Both";
}

/** Exact Fits dropdown labels. B is the create-part default. */
export function spareFitsOptionLabel(fits: string): string {
  if (fits === "PRIME_MOVER") return "P (Prime mover)";
  if (fits === "TRAILER") return "T (Trailer)";
  return "B (Both) – Prime mover & Trailer";
}

export function spareCategoryPrefixFromList(category: string, categories: { name: string; prefix: string }[]): string {
  const needle = category.trim().toLowerCase();
  const found = categories.find((item) => item.name.toLowerCase() === needle || item.prefix.toLowerCase() === needle);
  if (found) return found.prefix.toUpperCase();
  const seed = SPARE_CATEGORY_SEED.find((item) => item.name.toLowerCase() === needle || item.prefix.toLowerCase() === needle);
  return seed?.prefix || "GEN";
}

/** Next code for a category and fits, for example BRK-T-0013. Older PREFIX-NNNN codes stay valid and do not share this sequence. */
export function nextSpareFitsCode(prefix: string, fits: string, existingCodes: string[]): string {
  const letter = spareFitsLetter(fits);
  const clean = prefix.trim().toUpperCase() || "GEN";
  let max = 0;
  const patterned = new RegExp(`^${clean}-${letter}-(\\d+)$`, "i");
  for (const code of existingCodes) {
    const match = code.trim().match(patterned);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${clean}-${letter}-${String(max + 1).padStart(4, "0")}`;
}

export function spareDisplayName(input: { partType: string; position?: string; makeModel?: string; sizeSpec?: string }): string {
  return [input.partType, input.position, input.makeModel, input.sizeSpec]
    .map((item) => (item || "").trim())
    .filter(Boolean)
    .join(" – ");
}

export function splitSpareList(value: string): string[] {
  return value
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function spareSearchKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = i - 1;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
      prev = current;
    }
  }
  return row[b.length];
}

export function spareTextMatches(haystack: string, needle: string): boolean {
  const query = spareSearchKey(needle);
  if (!query) return true;
  const compact = spareSearchKey(haystack);
  if (!compact) return false;
  if (compact.includes(query) || query.includes(compact)) return true;
  const tokens = haystack.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const queryTokens = needle.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return queryTokens.every((token) => {
    const key = spareSearchKey(token);
    if (!key) return true;
    if (compact.includes(key)) return true;
    return tokens.some((part) => {
      const other = spareSearchKey(part);
      if (!other) return false;
      if (other.includes(key) || key.includes(other)) return true;
      const limit = key.length >= 6 ? 2 : key.length >= 4 ? 1 : 0;
      return limit > 0 && levenshtein(other, key) <= limit;
    });
  });
}

export type SpareSearchPart = {
  id: string;
  code: string;
  name: string;
  category: string;
  partType: string;
  fits: string;
  brand: string;
  shelfLocation: string;
  oemNumbers: string[];
  aliases: string[];
  compatibleModels: string[];
  makeModel: string;
  qty: number;
};

export function sparePartSearchBlob(part: SpareSearchPart): string {
  return [
    part.code,
    part.name,
    part.category,
    part.partType,
    part.brand,
    part.makeModel,
    part.shelfLocation,
    spareFitsLabel(part.fits),
    ...part.oemNumbers,
    ...part.aliases,
    ...part.compatibleModels,
  ].join(" ");
}

export function sparePartMatchesQuery(part: SpareSearchPart, query: string, truckMakeModel = ""): boolean {
  const needle = query.trim();
  if (!needle) return true;
  if (spareTextMatches(sparePartSearchBlob(part), needle)) return true;
  if (truckMakeModel && spareTextMatches(sparePartSearchBlob(part), truckMakeModel)) return true;
  return false;
}

/** Higher rank means a better name-first match. Part type, display name, and aliases beat a code-only hit. */
export function sparePartSearchRank(part: SpareSearchPart, query: string, truckMakeModel = ""): number {
  const needle = query.trim();
  if (!needle) return 0;
  const nameFields = [part.name, part.partType, ...part.aliases];
  const queryKey = spareSearchKey(needle);
  const nameHit = nameFields.some((field) => {
    const fieldKey = spareSearchKey(field);
    return Boolean(queryKey) && (fieldKey.includes(queryKey) || (fieldKey.length >= 4 && queryKey.includes(fieldKey)));
  });
  if (nameHit) return 3;
  if (truckMakeModel && nameFields.some((field) => spareSearchKey(field).includes(spareSearchKey(truckMakeModel)))) return 2;
  if (spareTextMatches(part.code, needle)) return 1;
  if (sparePartMatchesQuery(part, needle, truckMakeModel)) return 1;
  return 0;
}

export function sparePartListLabel(name: string, code: string): string {
  return `${name} · ${code}`;
}

export function spareExactDisplayName(left: string, right: string): boolean {
  const a = spareSearchKey(left);
  const b = spareSearchKey(right);
  return Boolean(a) && a === b;
}

export function spareNamesSimilar(left: string, right: string): boolean {
  const a = spareSearchKey(left);
  const b = spareSearchKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) >= 6;
  const limit = Math.min(a.length, b.length) >= 10 ? 2 : 1;
  return levenshtein(a, b) <= limit;
}

export function spareOemOverlap(left: string[], right: string[]): boolean {
  const keys = new Set(left.map(spareSearchKey).filter(Boolean));
  return right.some((item) => keys.has(spareSearchKey(item)));
}
