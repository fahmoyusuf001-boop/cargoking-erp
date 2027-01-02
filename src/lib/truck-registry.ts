import { truckFuelDetails } from "@/lib/fuel-records";
import { fleetOwnerFromCompany, ownerKey, truckOwnerName } from "@/lib/transport";

export const TWO_NAMES_MESSAGE =
  "Please enter at least 2 names for the truck owner/company (e.g. First & Last name or Company name).";

export const ONE_TRUCK_ONE_OWNER = "A truck cannot be registered to two owners.";

/** Trim, drop spaces/hyphens/punctuation, and uppercase so `KCG 227W` and `kcg-227w` are the same plate. */
export function normalizeTruckPlate(value: string | null | undefined): string {
  return (value || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/** Words with at least 2 letters, ignoring extra whitespace and punctuation. */
export function nameTokens(value: string | null | undefined): string[] {
  return (value || "")
    .split(/[^A-Za-z]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

export function hasTwoNames(value: string | null | undefined): boolean {
  return nameTokens(value).length >= 2;
}

/** Built-in own-fleet choices. `CARGOKING`, `NEXUS`, `Nexus`, and Cargoking company labels stay valid. */
export function isBuiltInFleetCompany(value: string | null | undefined): boolean {
  const key = (value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return false;
  if (key === "cargoking" || key === "nexus") return true;
  if (key.includes("cargoking")) return true;
  if (key === "nexus" || key.startsWith("nexus ")) return true;
  return false;
}

export function canonicalOwnerKey(name: string | null | undefined): string {
  const key = ownerKey(name);
  if (!key) return "";
  if (key.includes("cargoking") || key === "cargoking") return "cargoking";
  if (key === "nexus" || key.startsWith("nexus ")) return "nexus";
  return key;
}

export function twoNameIssue(value: string | null | undefined, options?: { allowBuiltIn?: boolean; required?: boolean }): string | null {
  const text = (value || "").trim();
  if (!text) return options?.required ? TWO_NAMES_MESSAGE : null;
  if (options?.allowBuiltIn && isBuiltInFleetCompany(text)) return null;
  if (!hasTwoNames(text)) return TWO_NAMES_MESSAGE;
  return null;
}

export function ownFleetCompany(company: string | null | undefined, truckCompany?: string | null): boolean {
  const mapped = fleetOwnerFromCompany((truckCompany || company || "").trim() || "Other");
  const key = (company || "").trim().toUpperCase();
  return mapped.ownerCompany === "CARGOKING" || mapped.ownerCompany === "NEXUS" || key === "CARGOKING" || key === "NEXUS";
}

/** Validate owner / company names on truck create and edit. Own-fleet Cargoking/Nexus labels stay allowed. */
export function truckOwnerFieldsIssue(input: {
  ownerName?: string | null;
  ownerCompany?: string | null;
  ownerOther?: string | null;
  transporterName?: string | null;
  truckCompany?: string | null;
}): string | null {
  const truckCompany = (input.truckCompany || "").trim();
  const ownerName = (input.ownerName || "").trim();
  const ownerOther = (input.ownerOther || "").trim();
  const transporterName = (input.transporterName || "").trim();
  const ownFleet = ownFleetCompany(input.ownerCompany, truckCompany);

  if (ownerName) {
    const issue = twoNameIssue(ownerName, { allowBuiltIn: ownFleet });
    if (issue) return issue;
  } else if (!ownFleet) {
    return TWO_NAMES_MESSAGE;
  }

  if (!ownFleet) {
    for (const field of [truckCompany, ownerOther, transporterName]) {
      if (!field) continue;
      const issue = twoNameIssue(field, { allowBuiltIn: true });
      if (issue) return issue;
    }
    if (!truckCompany && !ownerOther && !transporterName && !ownerName) return TWO_NAMES_MESSAGE;
  } else if (truckCompany) {
    const issue = twoNameIssue(truckCompany, { allowBuiltIn: true });
    if (issue) return issue;
  }

  return null;
}

export function registeredTruckOwner(truck: { ownerName?: string | null; transporterName?: string | null; ownerCompany?: string | null; ownerOther?: string | null; truckCompany?: string | null }): string {
  return (truck.ownerName || "").trim() || truckOwnerName(truck);
}

export function duplicateTruckMessage(plate: string, owner: string): string {
  const shown = normalizeTruckPlate(plate) || plate.trim().toUpperCase();
  const registered = (owner || "").trim() || "another owner";
  return `Truck ${shown} is already registered under ${registered}. ${ONE_TRUCK_ONE_OWNER}`;
}

export function conflictingOwnerMessage(plate: string, existingOwner: string, enteredOwner?: string): string {
  const shown = normalizeTruckPlate(plate) || plate.trim().toUpperCase();
  const registered = (existingOwner || "").trim() || "another owner";
  if (enteredOwner && canonicalOwnerKey(enteredOwner) !== canonicalOwnerKey(existingOwner)) {
    return `Truck ${shown} is already registered under ${registered}. ${ONE_TRUCK_ONE_OWNER}`;
  }
  return `Truck ${shown} is already registered under ${registered}. Use that owner. ${ONE_TRUCK_ONE_OWNER}`;
}

export type RegistryTruck = {
  id: string;
  registration: string;
  ownerName?: string | null;
  ownerOther?: string | null;
  transporterName?: string | null;
  truckCompany?: string | null;
  ownerCompany?: string | null;
  trailerPlate?: string | null;
  chassisNumber?: string | null;
};

export type FieldLoadOwnerRow = {
  id?: string;
  plate: string;
  ownerName?: string | null;
  truckId?: string | null;
};

export type LinkedOwnerRecord = {
  id?: string;
  truckId?: string | null;
  plate?: string | null;
  owner?: string | null;
  company?: string | null;
  source: string;
};

export type CleanupKind = "single-name" | "duplicate-plate" | "near-duplicate" | "duplicate-trailer" | "duplicate-chassis" | "conflicting-owner" | "record-mismatch";

export type CleanupItem = {
  key: string;
  kind: CleanupKind;
  truckId: string | null;
  registration: string;
  ownerName: string;
  ownerOther: string;
  transporterName: string;
  truckCompany: string;
  ownerCompany: string;
  trailerPlate: string;
  chassisNumber: string;
  reasons: string[];
  related: string[];
};

function fieldText(value: string | null | undefined): string {
  return (value || "").trim();
}

function flaggedNameFields(truck: RegistryTruck): string[] {
  const ownFleet = ownFleetCompany(truck.ownerCompany, truck.truckCompany);
  const fields: [string, string][] = [
    ["Truck Owner", fieldText(truck.ownerName)],
    ["Owner other", fieldText(truck.ownerOther)],
    ["Transporter", fieldText(truck.transporterName)],
    ["Truck Company", fieldText(truck.truckCompany)],
  ];
  const reasons: string[] = [];
  for (const [label, value] of fields) {
    if (!value) continue;
    if (ownFleet && isBuiltInFleetCompany(value)) continue;
    if (isBuiltInFleetCompany(value) && (label === "Truck Company" || label === "Transporter" || label === "Owner other")) continue;
    if (!hasTwoNames(value)) reasons.push(`${label} "${value}" has fewer than 2 names`);
  }
  return reasons;
}

function platesNearDuplicate(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  return shorter.length >= 5 && longer.startsWith(shorter);
}

function pushItem(items: CleanupItem[], truck: RegistryTruck | null, extra: Partial<CleanupItem> & { kind: CleanupKind; reasons: string[]; registration: string }) {
  items.push({
    key: extra.key || `${extra.kind}:${truck?.id || extra.registration}:${extra.reasons.join("|")}`,
    kind: extra.kind,
    truckId: truck?.id || extra.truckId || null,
    registration: extra.registration,
    ownerName: fieldText(truck?.ownerName) || extra.ownerName || "",
    ownerOther: fieldText(truck?.ownerOther) || extra.ownerOther || "",
    transporterName: fieldText(truck?.transporterName) || extra.transporterName || "",
    truckCompany: fieldText(truck?.truckCompany) || extra.truckCompany || "",
    ownerCompany: fieldText(truck?.ownerCompany) || extra.ownerCompany || "",
    trailerPlate: fieldText(truck?.trailerPlate) || extra.trailerPlate || "",
    chassisNumber: fieldText(truck?.chassisNumber) || extra.chassisNumber || "",
    reasons: extra.reasons,
    related: extra.related || [],
  });
}

/** Flag existing trucks that still have single-word owners, duplicate plates, or conflicting owners. */
export function detectTruckCleanup(trucks: RegistryTruck[], fieldLoads: FieldLoadOwnerRow[] = [], linkedRecords: LinkedOwnerRecord[] = []): CleanupItem[] {
  const items: CleanupItem[] = [];

  for (const truck of trucks) {
    const reasons = flaggedNameFields(truck);
    if (reasons.length) {
      pushItem(items, truck, {
        kind: "single-name",
        registration: truck.registration,
        reasons,
      });
    }
  }

  const byPlate = new Map<string, RegistryTruck[]>();
  for (const truck of trucks) {
    const key = normalizeTruckPlate(truck.registration);
    if (!key) continue;
    byPlate.set(key, [...(byPlate.get(key) || []), truck]);
  }
  for (const [plate, group] of byPlate) {
    if (group.length < 2) continue;
    for (const truck of group) {
      const others = group.filter((row) => row.id !== truck.id).map((row) => `${row.registration} · ${truckOwnerName(row)}`);
      pushItem(items, truck, {
        kind: "duplicate-plate",
        registration: truck.registration,
        reasons: [`Exact duplicate registration ${plate}`],
        related: others,
      });
    }
  }

  const plateEntries = [...byPlate.entries()];
  for (let i = 0; i < plateEntries.length; i += 1) {
    for (let j = i + 1; j < plateEntries.length; j += 1) {
      const [leftPlate, leftGroup] = plateEntries[i];
      const [rightPlate, rightGroup] = plateEntries[j];
      if (!platesNearDuplicate(leftPlate, rightPlate)) continue;
      for (const truck of leftGroup) {
        pushItem(items, truck, {
          kind: "near-duplicate",
          registration: truck.registration,
          reasons: [`Near-duplicate registration ${leftPlate} vs ${rightPlate}`],
          related: rightGroup.map((row) => `${row.registration} · ${truckOwnerName(row)}`),
        });
      }
      for (const truck of rightGroup) {
        pushItem(items, truck, {
          kind: "near-duplicate",
          registration: truck.registration,
          reasons: [`Near-duplicate registration ${rightPlate} vs ${leftPlate}`],
          related: leftGroup.map((row) => `${row.registration} · ${truckOwnerName(row)}`),
        });
      }
    }
  }

  const byTrailer = new Map<string, RegistryTruck[]>();
  const byChassis = new Map<string, RegistryTruck[]>();
  for (const truck of trucks) {
    const trailer = normalizeTruckPlate(truck.trailerPlate);
    if (trailer) byTrailer.set(trailer, [...(byTrailer.get(trailer) || []), truck]);
    const chassis = normalizeTruckPlate(truck.chassisNumber);
    if (chassis) byChassis.set(chassis, [...(byChassis.get(chassis) || []), truck]);
  }
  for (const [trailer, group] of byTrailer) {
    if (group.length < 2) continue;
    for (const truck of group) {
      pushItem(items, truck, {
        kind: "duplicate-trailer",
        registration: truck.registration,
        reasons: [`Duplicate trailer plate ${trailer}`],
        related: group.filter((row) => row.id !== truck.id).map((row) => row.registration),
      });
    }
  }
  for (const [chassis, group] of byChassis) {
    if (group.length < 2) continue;
    for (const truck of group) {
      pushItem(items, truck, {
        kind: "duplicate-chassis",
        registration: truck.registration,
        reasons: [`Duplicate chassis number ${chassis}`],
        related: group.filter((row) => row.id !== truck.id).map((row) => row.registration),
      });
    }
  }

  const ownersByPlate = new Map<string, { owners: Map<string, string>; trucks: RegistryTruck[]; fieldOwners: string[] }>();
  for (const truck of trucks) {
    const plate = normalizeTruckPlate(truck.registration);
    if (!plate) continue;
    const current = ownersByPlate.get(plate) || { owners: new Map<string, string>(), trucks: [] as RegistryTruck[], fieldOwners: [] as string[] };
    const label = truckOwnerName(truck);
    const key = canonicalOwnerKey(label);
    if (key) current.owners.set(key, label);
    current.trucks.push(truck);
    ownersByPlate.set(plate, current);
  }
  for (const line of fieldLoads) {
    const plate = normalizeTruckPlate(line.plate);
    const owner = fieldText(line.ownerName);
    if (!plate || !owner) continue;
    const current = ownersByPlate.get(plate) || { owners: new Map<string, string>(), trucks: [] as RegistryTruck[], fieldOwners: [] as string[] };
    const key = canonicalOwnerKey(owner);
    if (key) current.owners.set(key, owner);
    current.fieldOwners.push(owner);
    ownersByPlate.set(plate, current);
  }
  for (const [plate, group] of ownersByPlate) {
    if (group.owners.size < 2) continue;
    const labels = [...group.owners.values()];
    const reason = `Plate ${plate} is recorded under multiple owners: ${labels.join(" · ")}`;
    if (group.trucks.length) {
      for (const truck of group.trucks) {
        pushItem(items, truck, {
          kind: "conflicting-owner",
          registration: truck.registration,
          reasons: [reason],
          related: labels,
        });
      }
    } else {
      pushItem(items, null, {
        kind: "conflicting-owner",
        registration: plate,
        reasons: [reason],
        related: labels,
        ownerName: labels[0] || "",
        truckId: null,
      });
    }
  }

  const truckById = new Map(trucks.map((truck) => [truck.id, truck]));
  const truckByPlate = new Map(trucks.map((truck) => [normalizeTruckPlate(truck.registration), truck]));
  for (const record of linkedRecords) {
    const truck = (record.truckId && truckById.get(record.truckId)) || truckByPlate.get(normalizeTruckPlate(record.plate));
    if (!truck) continue;
    const identity = truckFuelDetails({ ...truck, status: "AVAILABLE" }) || { owner: "", company: "" };
    const belongs = (value: string) => {
      const key = canonicalOwnerKey(value);
      return Boolean(key) && (key === canonicalOwnerKey(identity.owner) || key === canonicalOwnerKey(identity.company));
    };
    const reasons: string[] = [];
    const owner = fieldText(record.owner);
    const company = fieldText(record.company);
    if (owner && identity.owner && !belongs(owner)) {
      reasons.push(`${record.source} owner "${owner}" does not match registered owner "${identity.owner}"`);
    }
    if (company && identity.company && !belongs(company)) {
      reasons.push(`${record.source} company "${company}" does not match registered company "${identity.company}"`);
    }
    if (!reasons.length) continue;
    pushItem(items, truck, {
      kind: "record-mismatch",
      registration: truck.registration,
      reasons,
      related: [record.source, record.id || ""].filter(Boolean),
    });
  }

  return items;
}

export function cleanupCount(items: CleanupItem[]): number {
  return items.length;
}

export function findTruckByPlate<T extends { id: string; registration: string }>(trucks: T[], plate: string, excludeId?: string | null): T | null {
  const key = normalizeTruckPlate(plate);
  if (!key) return null;
  return trucks.find((truck) => truck.id !== excludeId && normalizeTruckPlate(truck.registration) === key) || null;
}

export function fieldOwnerConflictIssue(
  plate: string,
  ownerName: string,
  fieldLoads: FieldLoadOwnerRow[],
  excludeId?: string | null,
): string | null {
  const key = normalizeTruckPlate(plate);
  const entered = canonicalOwnerKey(ownerName);
  if (!key || !entered) return null;
  for (const line of fieldLoads) {
    if (excludeId && line.id === excludeId) continue;
    if (normalizeTruckPlate(line.plate) !== key) continue;
    const existing = fieldText(line.ownerName);
    if (!existing) continue;
    if (canonicalOwnerKey(existing) !== entered) return conflictingOwnerMessage(plate, existing, ownerName);
  }
  return null;
}
