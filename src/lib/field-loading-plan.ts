/** Helpers for the Pending Loading inline plan forms. */

export type PlanPick = {
  key: string;
  blId: string;
  container: string;
  label: string;
  locationKey: string;
  location: string;
  blNumber: string;
};

export type PlanRowLike = {
  id: string;
  blNumber: string;
  locationKey: string;
  location: string;
  containers: string[];
  containerLabels: string[];
};

export function planPickKey(blId: string, container: string): string {
  return `${blId}|${container}`;
}

export function planPicksForRow(row: PlanRowLike): PlanPick[] {
  if (!row.containers.length) {
    return [{
      key: planPickKey(row.id, ""),
      blId: row.id,
      container: "",
      label: "Loose cargo",
      locationKey: row.locationKey,
      location: row.location,
      blNumber: row.blNumber,
    }];
  }
  return row.containers.map((number, index) => ({
    key: planPickKey(row.id, number),
    blId: row.id,
    container: number,
    label: row.containerLabels[index] || number,
    locationKey: row.locationKey,
    location: row.location,
    blNumber: row.blNumber,
  }));
}

export function selectedPlanPicks(rows: PlanRowLike[], selected: Record<string, boolean>): PlanPick[] {
  const picks: PlanPick[] = [];
  for (const row of rows) {
    for (const pick of planPicksForRow(row)) {
      if (selected[pick.key]) picks.push(pick);
    }
  }
  return picks;
}

export function selectedPicksForBl(row: PlanRowLike, selected: Record<string, boolean>): PlanPick[] {
  return planPicksForRow(row).filter((pick) => selected[pick.key]);
}

export function planLocationsMixed(picks: { locationKey: string }[]): boolean {
  return new Set(picks.map((pick) => pick.locationKey)).size > 1;
}

export function selectedBlIds(picks: { blId: string }[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const pick of picks) {
    if (seen.has(pick.blId)) continue;
    seen.add(pick.blId);
    ids.push(pick.blId);
  }
  return ids;
}

function lineIndexes(fields: Record<string, string>): string[] {
  return Object.keys(fields)
    .filter((key) => /^pick_\d+$/.test(key))
    .map((key) => key.slice(5))
    .sort((left, right) => Number(left) - Number(right));
}

/** Rebuild pick/truck indexes so several BL forms can share one gate pass. */
export function combinePlanFields(groups: Record<string, string>[], shared: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...shared };
  let index = 0;
  for (const group of groups) {
    for (const old of lineIndexes(group)) {
      if ((group[`load_${old}`] || "yes") !== "yes") continue;
      out[`pick_${index}`] = group[`pick_${old}`] || "";
      out[`load_${index}`] = "yes";
      out[`container_${index}`] = group[`container_${old}`] || "";
      out[`truckMode_${index}`] = group[`truckMode_${old}`] || "registered";
      out[`truck_${index}`] = group[`truck_${old}`] || "";
      out[`truckId_${index}`] = group[`truckId_${old}`] || "";
      if (group[`owner_${old}`]) out[`owner_${index}`] = group[`owner_${old}`];
      if (group[`phone_${old}`]) out[`phone_${index}`] = group[`phone_${old}`];
      index += 1;
    }
  }
  return out;
}

export function planColumnCount(canConfirm: boolean): number {
  return canConfirm ? 12 : 11;
}
