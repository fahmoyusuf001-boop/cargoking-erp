import { canonicalOwnerCompanyName, fleetOwnerFromCompany, ownerKey, ownerLabel, storeOwnerName } from "@/lib/transport";
import {
  hasTwoNames,
  isBuiltInFleetCompany,
  twoNameIssue,
  type RegistryTruck,
} from "@/lib/truck-registry";

export type OwnerCompanyTruck = RegistryTruck & { truckType?: string | null };

export type OwnerCompanyGroup = {
  key: string;
  name: string;
  truckCount: number;
  ownerTruckCount: number;
  companyTruckCount: number;
  usedAsOwner: boolean;
  usedAsCompany: boolean;
  leftoverRecords: number;
};

export type RenameTargets = {
  ownerName: string;
  companyName: string;
};

export type TruckNamePatch = {
  ownerName: string | null;
  truckCompany: string | null;
  ownerOther: string | null;
  transporterName: string | null;
  ownerCompany: string;
  ownFleet: boolean;
};

function text(value: string | null | undefined): string {
  return (value || "").trim();
}

export function namesMatch(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = ownerKey(left);
  const b = ownerKey(right);
  return Boolean(a) && a === b;
}

/** Single-word owner/company names that the two-name rule flags. Cargoking and Nexus stay exempt. */
export function isFlaggedOwnerCompanyName(value: string | null | undefined): boolean {
  const name = text(value);
  if (!name) return false;
  if (isBuiltInFleetCompany(name)) return false;
  return !hasTwoNames(name);
}

export function isAllowedRenameName(value: string | null | undefined): boolean {
  return !twoNameIssue(value, { allowBuiltIn: true, required: true });
}

export function truckOwnerFields(truck: OwnerCompanyTruck): string[] {
  return [text(truck.ownerName)].filter(Boolean);
}

export function truckCompanyFields(truck: OwnerCompanyTruck): string[] {
  return [text(truck.truckCompany), text(truck.ownerOther), text(truck.transporterName)].filter(Boolean);
}

export function truckHasOwnerCompanyName(truck: OwnerCompanyTruck, name: string): boolean {
  return [...truckOwnerFields(truck), ...truckCompanyFields(truck)].some((value) => namesMatch(value, name));
}

function preferLabel(current: string, next: string): string {
  if (!current) return next;
  if (current === current.toUpperCase() && next !== next.toUpperCase()) return next;
  return current;
}

function addName(map: Map<string, string>, value: string | null | undefined) {
  const name = text(value);
  const key = ownerKey(name);
  if (!key) return;
  map.set(key, preferLabel(map.get(key) || "", name));
}

/** One cleanup row per flagged owner/company name, with how many trucks it covers. */
export function groupFlaggedOwnerCompanies(
  trucks: OwnerCompanyTruck[],
  extraNames: { name: string; records?: number }[] = [],
): OwnerCompanyGroup[] {
  const groups = new Map<string, OwnerCompanyGroup>();

  const ensure = (raw: string): OwnerCompanyGroup | null => {
    if (!isFlaggedOwnerCompanyName(raw)) return null;
    const key = ownerKey(raw);
    const current = groups.get(key) || {
      key,
      name: raw.trim(),
      truckCount: 0,
      ownerTruckCount: 0,
      companyTruckCount: 0,
      usedAsOwner: false,
      usedAsCompany: false,
      leftoverRecords: 0,
    };
    current.name = preferLabel(current.name, raw.trim());
    groups.set(key, current);
    return current;
  };

  for (const truck of trucks) {
    const ownerHits = truckOwnerFields(truck).filter(isFlaggedOwnerCompanyName);
    const companyHits = truckCompanyFields(truck).filter(isFlaggedOwnerCompanyName);
    const seen = new Set<string>();
    for (const name of ownerHits) {
      const group = ensure(name);
      if (!group || seen.has(group.key)) continue;
      seen.add(group.key);
      group.truckCount += 1;
      group.ownerTruckCount += 1;
      group.usedAsOwner = true;
    }
    for (const name of companyHits) {
      const group = ensure(name);
      if (!group) continue;
      group.usedAsCompany = true;
      if (seen.has(group.key)) {
        group.companyTruckCount += 1;
        continue;
      }
      seen.add(group.key);
      group.truckCount += 1;
      group.companyTruckCount += 1;
    }
  }

  for (const extra of extraNames) {
    const group = ensure(extra.name);
    if (!group) continue;
    group.leftoverRecords += extra.records ?? 1;
    if (!group.usedAsOwner && !group.usedAsCompany) group.usedAsCompany = true;
  }

  return [...groups.values()].sort((a, b) => b.truckCount - a.truckCount || a.name.localeCompare(b.name));
}

export function collectExistingOwnerCompanyNames(
  trucks: OwnerCompanyTruck[],
  companies: { name: string }[] = [],
): string[] {
  const names = new Map<string, string>();
  for (const truck of trucks) {
    for (const value of [...truckOwnerFields(truck), ...truckCompanyFields(truck)]) addName(names, value);
  }
  for (const company of companies) addName(names, company.name);
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export function matchingExistingName(wanted: string, existing: string[]): string | null {
  const key = ownerKey(wanted);
  if (!key) return null;
  return existing.find((name) => ownerKey(name) === key) || null;
}

export function combineTargetName(targets: RenameTargets, fromName: string, existing: string[]): string | null {
  for (const candidate of [targets.ownerName, targets.companyName]) {
    const match = matchingExistingName(candidate, existing);
    if (match && !namesMatch(match, fromName)) return match;
  }
  return null;
}

export function resolveRenameTargets(input: {
  fromName: string;
  newName?: string | null;
  existingCompany?: string | null;
  existingNames?: string[];
}): RenameTargets {
  const typed = canonicalOwnerCompanyName(input.newName);
  const chosen = text(input.existingCompany);
  if (typed && chosen) throw new Error("Type a new name, or choose an existing company. Do not do both.");
  if (!typed && !chosen) throw new Error("Type a new name, or choose an existing company.");
  const existing = input.existingNames || [];
  const next = matchingExistingName(typed || chosen, existing) || typed || canonicalOwnerCompanyName(chosen);
  const stored = canonicalOwnerCompanyName(next);
  return { ownerName: stored, companyName: stored };
}

export function renameTargetsIssue(targets: RenameTargets): string | null {
  return twoNameIssue(targets.ownerName, { allowBuiltIn: true, required: true })
    || twoNameIssue(targets.companyName, { allowBuiltIn: true, required: true });
}

/** Rewrite only the fields that still hold the flagged name. Distinct valid owner or company names stay. */
export function rewriteTruckOwnerCompany(
  truck: OwnerCompanyTruck,
  fromName: string,
  targets: RenameTargets,
): TruckNamePatch | null {
  const ownerMatch = namesMatch(truck.ownerName, fromName);
  const companyMatch = namesMatch(truck.truckCompany, fromName);
  const otherMatch = namesMatch(truck.ownerOther, fromName);
  const transporterMatch = namesMatch(truck.transporterName, fromName);
  if (!ownerMatch && !companyMatch && !otherMatch && !transporterMatch) return null;

  const ownerName = ownerMatch ? storeOwnerName(targets.ownerName) : text(truck.ownerName);
  let truckCompany = companyMatch ? storeOwnerName(targets.companyName) : text(truck.truckCompany);
  if (!truckCompany && (otherMatch || transporterMatch) && !text(truck.truckCompany)) {
    truckCompany = targets.companyName;
  }
  const mapped = fleetOwnerFromCompany(truckCompany || ownerName || targets.companyName);
  const ownerOther = otherMatch || companyMatch
    ? (mapped.ownerOther || targets.companyName)
    : (text(truck.ownerOther) || mapped.ownerOther);
  const transporterName = ownerLabel(mapped.ownerCompany, ownerOther, ownerName || targets.ownerName);

  return {
    ownerName: ownerName || null,
    truckCompany: truckCompany || mapped.ownerOther || null,
    ownerOther: ownerOther || null,
    transporterName,
    ownerCompany: mapped.ownerCompany,
    ownFleet: mapped.ownerCompany === "CARGOKING",
  };
}

export function usedAsLabel(group: OwnerCompanyGroup): string {
  if (group.usedAsOwner && group.usedAsCompany) return "Owner and company";
  if (group.usedAsOwner) return "Owner";
  return "Company";
}

export type LinkedNameDecision = "rename" | "fill" | "keep" | "conflict";

/** Old name follows the rename. Blank can be filled. A genuinely different name is a conflict. */
export function linkedNameDecision(current: string | null | undefined, fromName: string, nextName: string): LinkedNameDecision {
  const value = (current || "").trim();
  if (!value) return "fill";
  if (namesMatch(value, fromName)) return "rename";
  if (namesMatch(value, nextName)) return "keep";
  return "conflict";
}

export function renamePreviewText(fromName: string, targets: RenameTargets): string {
  if (namesMatch(targets.ownerName, targets.companyName)) {
    return `Owner and company fields named ${fromName} will become ${targets.ownerName}.`;
  }
  return `Owner fields named ${fromName} will become ${targets.ownerName}. Company fields named ${fromName} will become ${targets.companyName}.`;
}
