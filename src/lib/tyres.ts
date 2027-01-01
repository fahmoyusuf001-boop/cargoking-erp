export const TYRE_CONDITIONS = ["NEW", "RE-TREAD"] as const;
export type TyreCondition = (typeof TYRE_CONDITIONS)[number];

export const TYRE_POSITIONS = [
  { key: "steer-left", label: "Steer left", short: "steer L" },
  { key: "steer-right", label: "Steer right", short: "steer R" },
  { key: "drive-1-outer-left", label: "Drive axle 1 outer left", short: "drive 1 L outer" },
  { key: "drive-1-inner-left", label: "Drive axle 1 inner left", short: "drive 1 L inner" },
  { key: "drive-1-inner-right", label: "Drive axle 1 inner right", short: "drive 1 R inner" },
  { key: "drive-1-outer-right", label: "Drive axle 1 outer right", short: "drive 1 R outer" },
  { key: "drive-2-outer-left", label: "Drive axle 2 outer left", short: "drive 2 L outer" },
  { key: "drive-2-inner-left", label: "Drive axle 2 inner left", short: "drive 2 L inner" },
  { key: "drive-2-inner-right", label: "Drive axle 2 inner right", short: "drive 2 R inner" },
  { key: "drive-2-outer-right", label: "Drive axle 2 outer right", short: "drive 2 R outer" },
  { key: "trailer-1-outer-left", label: "Trailer axle 1 outer left", short: "trailer 1 L outer" },
  { key: "trailer-1-inner-left", label: "Trailer axle 1 inner left", short: "trailer 1 L inner" },
  { key: "trailer-1-inner-right", label: "Trailer axle 1 inner right", short: "trailer 1 R inner" },
  { key: "trailer-1-outer-right", label: "Trailer axle 1 outer right", short: "trailer 1 R outer" },
  { key: "trailer-2-outer-left", label: "Trailer axle 2 outer left", short: "trailer 2 L outer" },
  { key: "trailer-2-inner-left", label: "Trailer axle 2 inner left", short: "trailer 2 L inner" },
  { key: "trailer-2-inner-right", label: "Trailer axle 2 inner right", short: "trailer 2 R inner" },
  { key: "trailer-2-outer-right", label: "Trailer axle 2 outer right", short: "trailer 2 R outer" },
  { key: "trailer-3-outer-left", label: "Trailer axle 3 outer left", short: "trailer 3 L outer" },
  { key: "trailer-3-inner-left", label: "Trailer axle 3 inner left", short: "trailer 3 L inner" },
  { key: "trailer-3-inner-right", label: "Trailer axle 3 inner right", short: "trailer 3 R inner" },
  { key: "trailer-3-outer-right", label: "Trailer axle 3 outer right", short: "trailer 3 R outer" },
  { key: "spare", label: "Spare", short: "spare" },
] as const;

export type TyrePositionKey = (typeof TYRE_POSITIONS)[number]["key"];

export function normalizeTyreSerial(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function tyreConditionOk(value: string): value is TyreCondition {
  return (TYRE_CONDITIONS as readonly string[]).includes(value);
}

export function tyrePositionOk(value: string): value is TyrePositionKey {
  return TYRE_POSITIONS.some((row) => row.key === value);
}

export function tyrePositionLabel(key: string): string {
  return TYRE_POSITIONS.find((row) => row.key === key)?.label || key;
}

export function tyrePositionShort(key: string): string {
  return TYRE_POSITIONS.find((row) => row.key === key)?.short || key;
}

export function spareNeedsTyreSerial(part: { code?: string | null; category?: string | null; partType?: string | null; name?: string | null }): boolean {
  const prefix = (part.code || "").split("-")[0]?.trim().toUpperCase() || "";
  const category = (part.category || "").trim().toUpperCase();
  const isTyr = prefix === "TYR" || category.includes("TYRE");
  if (!isTyr) return false;
  const type = (part.partType || "").trim().toLowerCase();
  if (type === "tube" || type === "rim") return false;
  const name = (part.name || "").trim().toLowerCase();
  if (name === "tube" || name === "rim") return false;
  return true;
}

export function tyreSerialConflictMessage(serial: string, plate: string): string {
  return `Serial ${serial} is already fitted on ${plate}. A Spares manager must approve before this tyre can be issued.`;
}

export function tyreMismatchAlert(input: {
  plate: string;
  position: string;
  fittedCondition: string;
  fittedSerial: string;
  foundSerial: string;
  foundCondition: string;
}): string {
  return `${input.plate}: ${tyrePositionShort(input.position)} tyre serial mismatch, fitted ${input.fittedCondition} ${input.fittedSerial}, found ${input.foundSerial} ${input.foundCondition}`;
}

export function tyreInspectionMismatch(input: {
  expectedSerial?: string | null;
  expectedCondition?: string | null;
  serialMatches: boolean;
  serialSeen: string;
  conditionSeen: string;
}): boolean {
  const expected = normalizeTyreSerial(input.expectedSerial || "");
  if (!expected) return false;
  if (input.serialMatches) {
    return (input.expectedCondition || "") === "NEW" && input.conditionSeen === "RE-TREAD";
  }
  const seen = normalizeTyreSerial(input.serialSeen);
  if (!seen) return true;
  if (seen !== expected) return true;
  return (input.expectedCondition || "") === "NEW" && input.conditionSeen === "RE-TREAD";
}

export type TyreIssueDraft = { serial: string; position: string; condition: string };

export function parseTyreIssueDrafts(qty: number, serials: string[], positions: string[], conditions: string[]): TyreIssueDraft[] {
  const rows: TyreIssueDraft[] = [];
  for (let index = 0; index < qty; index += 1) {
    rows.push({
      serial: normalizeTyreSerial(serials[index] || ""),
      position: (positions[index] || "").trim(),
      condition: (conditions[index] || "").trim().toUpperCase(),
    });
  }
  return rows;
}

export function tyreIssueDraftIssue(rows: TyreIssueDraft[]): string | null {
  if (!rows.length) return "Enter the tyre serial, position, and condition";
  const serials = new Set<string>();
  const positions = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (!row.serial) return `Enter the serial for tyre ${index + 1}`;
    if (!tyrePositionOk(row.position)) return `Choose the position for tyre ${index + 1}`;
    if (!tyreConditionOk(row.condition)) return `Choose NEW or RE-TREAD for tyre ${index + 1}`;
    if (serials.has(row.serial)) return `Serial ${row.serial} is entered twice`;
    if (positions.has(row.position)) return `${tyrePositionLabel(row.position)} is entered twice`;
    serials.add(row.serial);
    positions.add(row.position);
  }
  return null;
}
