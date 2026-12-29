import { fleetClass } from "@/lib/truck-owner-lock";
import { ownerKey, storeOwnerName } from "@/lib/transport";

export type NearDuplicatePair = {
  key: string;
  left: string;
  right: string;
  reason: string;
};

function editDistance(left: string, right: string): number {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const grid = Array.from({ length: rows }, () => Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) grid[i][0] = i;
  for (let j = 0; j < cols; j += 1) grid[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      grid[i][j] = Math.min(grid[i - 1][j] + 1, grid[i][j - 1] + 1, grid[i - 1][j - 1] + cost);
    }
  }
  return grid[left.length][right.length];
}

function nameTokens(key: string): string[] {
  return key.split(" ").filter(Boolean);
}

function lastWordLooksTruncated(left: string, right: string): boolean {
  const a = nameTokens(left);
  const b = nameTokens(right);
  if (a.length < 2 || a.length !== b.length) return false;
  if (a.slice(0, -1).join(" ") !== b.slice(0, -1).join(" ")) return false;
  const shorter = a[a.length - 1].length <= b[b.length - 1].length ? a[a.length - 1] : b[b.length - 1];
  const longer = a[a.length - 1].length <= b[b.length - 1].length ? b[b.length - 1] : a[a.length - 1];
  return shorter.length >= 2 && longer.startsWith(shorter) && longer.length - shorter.length <= 3;
}

function oneWordLooksMisspelled(left: string, right: string): boolean {
  const a = nameTokens(left);
  const b = nameTokens(right);
  if (!a.length || a.length !== b.length) return false;
  let changed = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) continue;
    changed += 1;
    const limit = Math.min(a[i].length, b[i].length) >= 6 ? 2 : 1;
    if (Math.min(a[i].length, b[i].length) < 4 || editDistance(a[i], b[i]) > limit) return false;
  }
  return changed === 1;
}

/** Near-duplicates are similar names that are not the same after case, spacing, and punctuation. */
export function nearDuplicateReason(left: string, right: string): string | null {
  const a = ownerKey(left);
  const b = ownerKey(right);
  if (!a || !b || a === b) return null;
  const fleetLeft = fleetClass(left);
  const fleetRight = fleetClass(right);
  if (fleetLeft !== "OTHER" && fleetLeft === fleetRight) {
    return `${storeOwnerName(left)} and ${storeOwnerName(right)} are both ${fleetLeft === "CARGOKING" ? "Cargoking" : "Nexus"} names.`;
  }
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length >= 6 && longer.startsWith(shorter) && longer.length - shorter.length <= 6) {
    return `${storeOwnerName(left)} and ${storeOwnerName(right)} look like the same owner or company.`;
  }
  if (lastWordLooksTruncated(a, b) || oneWordLooksMisspelled(a, b)) {
    return `${storeOwnerName(left)} and ${storeOwnerName(right)} look like the same owner or company.`;
  }
  if (Math.min(a.length, b.length) >= 8 && editDistance(a, b) <= 2) {
    return `${storeOwnerName(left)} and ${storeOwnerName(right)} look like the same owner or company.`;
  }
  return null;
}

/** A new name that is close to an existing one. An exact existing name is not a warning. */
export function similarExistingName(candidate: string, existing: string[]): string | null {
  const key = ownerKey(candidate);
  if (!key) return null;
  if (existing.some((name) => ownerKey(name) === key)) return null;
  for (const name of existing) {
    if (nearDuplicateReason(candidate, name)) return storeOwnerName(name) || name.trim();
  }
  return null;
}

export function similarNameMessage(existing: string): string {
  return `A similar name already exists: ${storeOwnerName(existing) || existing}`;
}

export function findNearDuplicatePairs(names: string[]): NearDuplicatePair[] {
  const unique = new Map<string, string>();
  for (const name of names) {
    const key = ownerKey(name);
    if (!key || unique.has(key)) continue;
    unique.set(key, storeOwnerName(name) || name.trim());
  }
  const labels = [...unique.values()].sort((a, b) => a.localeCompare(b));
  const pairs: NearDuplicatePair[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const reason = nearDuplicateReason(labels[i], labels[j]);
      if (!reason) continue;
      pairs.push({ key: `${ownerKey(labels[i])}|${ownerKey(labels[j])}`, left: labels[i], right: labels[j], reason });
    }
  }
  return pairs;
}

export function uniqueCompanyChoices(companies: { id: string; name: string }[]): { id: string; name: string; label: string }[] {
  const chosen = new Map<string, { id: string; name: string; label: string }>();
  for (const row of companies) {
    const key = ownerKey(row.name);
    if (!key) continue;
    const current = chosen.get(key);
    const label = storeOwnerName(row.name);
    if (!current || (row.name === label && current.name !== storeOwnerName(current.name))) {
      chosen.set(key, { id: row.id, name: row.name, label });
    }
  }
  return [...chosen.values()].sort((a, b) => a.label.localeCompare(b.label));
}
