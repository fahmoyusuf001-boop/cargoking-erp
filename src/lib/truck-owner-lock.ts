import { truckFuelDetails } from "@/lib/fuel-records";
import { ownerKey, storeOwnerName } from "@/lib/transport";
import { canonicalOwnerKey, isBuiltInFleetCompany, twoNameIssue } from "@/lib/truck-registry";

export const ONE_OWNER_MESSAGE = "A registered truck has one owner. Only Admin can change that owner on the truck record.";
export const REGISTERED_PLATE_MESSAGE = "This plate is already a registered truck. Choose Registered truck.";

export type RegisteredTruckIdentity = {
  id?: string;
  registration?: string | null;
  ownerName?: string | null;
  truckCompany?: string | null;
  transporterName?: string | null;
  ownerOther?: string | null;
  ownerCompany?: string | null;
  status?: string | null;
};

export function registeredTruckIdentity(truck: RegisteredTruckIdentity): { owner: string; company: string } {
  const details = truckFuelDetails({ ...truck, status: "AVAILABLE" });
  return {
    owner: details?.owner || storeOwnerName(truck.ownerName),
    company: details?.company || storeOwnerName(truck.truckCompany),
  };
}

export function sameOwnerName(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = canonicalOwnerKey(left);
  const b = canonicalOwnerKey(right);
  return Boolean(a) && a === b;
}

/** True when the stored name is this truck's owner, its company, or a legacy spelling of either. */
export function nameBelongsToTruck(truck: RegisteredTruckIdentity, value: string | null | undefined): boolean {
  const entered = (value || "").trim();
  if (!entered) return false;
  const identity = registeredTruckIdentity(truck);
  return sameOwnerName(entered, identity.owner) || sameOwnerName(entered, identity.company);
}

export function submittedOwnerConflict(submitted: string | null | undefined, registeredOwner: string): string | null {
  const entered = (submitted || "").trim();
  if (!entered) return null;
  if (sameOwnerName(entered, registeredOwner)) return null;
  return `${ONE_OWNER_MESSAGE} This truck is registered under ${registeredOwner || "its saved owner"}.`;
}

export function recordDisagreesWithTruck(
  truck: RegisteredTruckIdentity,
  record: { owner?: string | null; company?: string | null },
): string[] {
  const identity = registeredTruckIdentity(truck);
  const reasons: string[] = [];
  const owner = (record.owner || "").trim();
  const company = (record.company || "").trim();
  if (owner && identity.owner && !nameBelongsToTruck(truck, owner)) {
    reasons.push(`Record owner "${owner}" does not match registered owner "${identity.owner}"`);
  }
  if (company && identity.company && !nameBelongsToTruck(truck, company)) {
    reasons.push(`Record company "${company}" does not match registered company "${identity.company}"`);
  }
  return reasons;
}

export function companyVisibleInDropdown(name: string, usedNames: Iterable<string>): boolean {
  const clean = (name || "").trim();
  if (!clean) return false;
  if (!twoNameIssue(clean, { allowBuiltIn: true, required: true })) return true;
  if (isBuiltInFleetCompany(clean)) return true;
  const key = ownerKey(clean);
  for (const used of usedNames) {
    if (ownerKey(used) === key) return true;
  }
  return false;
}

export function fleetClass(company: string | null | undefined): "CARGOKING" | "NEXUS" | "OTHER" {
  const key = (company || "").trim().toLowerCase();
  if (key.includes("cargoking")) return "CARGOKING";
  if (key === "nexus" || key.startsWith("nexus ")) return "NEXUS";
  return "OTHER";
}
