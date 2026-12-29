import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import { isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { truckFuelDetails } from "@/lib/fuel-records";
import {
  collectExistingOwnerCompanyNames,
  combineTargetName,
  groupFlaggedOwnerCompanies,
  isFlaggedOwnerCompanyName,
  namesMatch,
  renameTargetsIssue,
  resolveRenameTargets,
  rewriteTruckOwnerCompany,
  type OwnerCompanyGroup,
} from "@/lib/owner-rename";
import { fleetOwnerFromCompany, ownerLabel, truckOwnerName } from "@/lib/transport";
import {
  detectTruckCleanup,
  duplicateTruckMessage,
  findTruckByPlate,
  normalizeTruckPlate,
  registeredTruckOwner,
  truckOwnerFieldsIssue,
  type CleanupItem,
} from "@/lib/truck-registry";
import { fleetClass, registeredTruckIdentity, sameOwnerName } from "@/lib/truck-owner-lock";
import { linkedNameDecision } from "@/lib/owner-rename";
import { rememberFuelCompany, resetFuelCompaniesMemo } from "@/server/fuel-store";
import { guardSimilarOwnerNames } from "@/server/similar-owner-name";
import { findNearDuplicatePairs } from "@/lib/owner-name";
import { buildSimilarNameGroups, type SimilarNameGroup } from "@/lib/owner-align";
import { canonicalOwnerCompanyName, discountNameKey, ownerKey, storeOwnerName } from "@/lib/transport";
import { OfficeError } from "@/server/office-store";

function assertAdmin(actor: Principal) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only Admin can review trucks that need cleanup.", 403);
}

function text(input: Record<string, string>, key: string): string {
  return String(input[key] ?? "").trim();
}

export async function listTruckCleanup(): Promise<CleanupItem[]> {
  const [trucks, fieldLoads, fuelRecords] = await Promise.all([
    prisma.truck.findMany({
      select: {
        id: true,
        registration: true,
        ownerName: true,
        ownerOther: true,
        transporterName: true,
        truckCompany: true,
        ownerCompany: true,
        trailerPlate: true,
        chassisNumber: true,
      },
      orderBy: { registration: "asc" },
    }),
    prisma.fieldLoadingTruck.findMany({
      where: { NOT: { plate: "" } },
      select: { id: true, plate: true, ownerName: true, truckId: true },
    }),
    prisma.fuelRecord.findMany({
      select: { id: true, truckId: true, truckNumber: true, truckOwner: true, truckCompany: true },
    }),
  ]);
  return detectTruckCleanup(
    trucks,
    fieldLoads,
    [
      ...fieldLoads.map((row) => ({ id: row.id, truckId: row.truckId, plate: row.plate, owner: row.ownerName, source: "Field Loading" })),
      ...fuelRecords.map((row) => ({ id: row.id, truckId: row.truckId, plate: row.truckNumber, owner: row.truckOwner, company: row.truckCompany, source: "Fuel record" })),
    ],
  );
}

export async function truckCleanupCount(): Promise<number> {
  const items = await listTruckCleanup();
  return items.length;
}

const truckNameSelect = {
  id: true,
  registration: true,
  ownerName: true,
  ownerOther: true,
  transporterName: true,
  truckCompany: true,
  ownerCompany: true,
  trailerPlate: true,
  chassisNumber: true,
} as const;

export async function listOwnerCompanyCleanup(): Promise<{
  groups: (OwnerCompanyGroup & { linkedConflicts: number })[];
  existingNames: string[];
  companies: { id: string; name: string }[];
  nearDuplicates: ReturnType<typeof findNearDuplicatePairs>;
}> {
  const [trucks, fieldLoads, fuelRecords, companies] = await Promise.all([
    prisma.truck.findMany({ select: truckNameSelect, orderBy: { registration: "asc" } }),
    prisma.fieldLoadingTruck.findMany({ where: { NOT: { plate: "" } }, select: { ownerName: true, truckId: true } }),
    prisma.fuelRecord.findMany({ select: { truckOwner: true, truckCompany: true, truckId: true } }),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
  ]);
  const extraNames = [
    ...fieldLoads.map((row) => ({ name: row.ownerName, records: 1 })),
    ...fuelRecords.flatMap((row) => [
      { name: row.truckOwner, records: 1 },
      { name: row.truckCompany, records: 1 },
    ]),
  ];
  const groups = groupFlaggedOwnerCompanies(trucks, extraNames).map((group) => {
    const truckIds = new Set(trucks.filter((truck) => [truck.ownerName, truck.ownerOther, truck.transporterName, truck.truckCompany].some((value) => namesMatch(value, group.name))).map((truck) => truck.id));
    let linkedConflicts = 0;
    for (const row of fuelRecords) {
      if (!row.truckId || !truckIds.has(row.truckId)) continue;
      const truck = trucks.find((item) => item.id === row.truckId);
      if (!truck) continue;
      const ownerDiffers = Boolean(row.truckOwner) && !namesMatch(row.truckOwner, group.name) && !namesMatch(row.truckOwner, truck.ownerName) && !namesMatch(row.truckOwner, truck.truckCompany);
      const companyDiffers = Boolean(row.truckCompany) && !namesMatch(row.truckCompany, group.name) && !namesMatch(row.truckCompany, truck.ownerName) && !namesMatch(row.truckCompany, truck.truckCompany);
      if (ownerDiffers || companyDiffers) linkedConflicts += 1;
    }
    for (const row of fieldLoads) {
      if (!row.truckId || !truckIds.has(row.truckId) || !row.ownerName) continue;
      const truck = trucks.find((item) => item.id === row.truckId);
      if (truck && !namesMatch(row.ownerName, group.name) && !namesMatch(row.ownerName, truck.ownerName) && !namesMatch(row.ownerName, truck.truckCompany)) linkedConflicts += 1;
    }
    return { ...group, linkedConflicts };
  });
  const existingNames = collectExistingOwnerCompanyNames(trucks, companies);
  return {
    groups,
    existingNames,
    companies,
    nearDuplicates: findNearDuplicatePairs(existingNames),
  };
}

export async function listSimilarNameGroups(): Promise<SimilarNameGroup[]> {
  const [trucks, companies, fuel, loads, dismissed, discounts] = await Promise.all([
    prisma.truck.findMany({ select: { ownerName: true, truckCompany: true, transporterName: true, ownerOther: true, ownerPhone: true } }),
    prisma.fuelCompany.findMany({ select: { name: true } }),
    prisma.fuelRecord.findMany({ select: { truckOwner: true, truckCompany: true } }),
    prisma.fieldLoadingTruck.findMany({ select: { ownerName: true } }),
    prisma.auditLog.findMany({ where: { entity: "OwnerNameDismiss" }, select: { entityId: true } }),
    prisma.fuelCompanyDiscount.findMany({ where: { reviewStatus: "APPROVED" }, select: { id: true, companyName: true, discountPerLitre: true, cycleStart: true, approvedAt: true }, orderBy: { approvedAt: "desc" } }),
  ]);
  const stats = new Map<string, { name: string; uses: number; phones: string[] }>();
  const add = (name: string | null | undefined, phone?: string | null) => {
    const key = ownerKey(name);
    if (!key) return;
    const current = stats.get(key) || { name: storeOwnerName(name), uses: 0, phones: [] };
    current.uses += 1;
    if (phone) current.phones.push(phone);
    stats.set(key, current);
  };
  for (const truck of trucks) {
    add(truck.ownerName, truck.ownerPhone);
    add(truck.truckCompany, truck.ownerPhone);
    add(truck.transporterName, truck.ownerPhone);
    add(truck.ownerOther, truck.ownerPhone);
  }
  for (const company of companies) add(company.name);
  for (const row of fuel) {
    add(row.truckOwner);
    add(row.truckCompany);
  }
  for (const row of loads) add(row.ownerName);
  return buildSimilarNameGroups([...stats.values()], dismissed.map((row) => row.entityId || "").filter(Boolean)).map((group) => {
    const keys = new Set(group.names.map((name) => ownerKey(name)));
    const latest = new Map<string, { id: string; companyName: string; discountPerLitre: number; cycleStart: string }>();
    for (const row of discounts) {
      if (!keys.has(ownerKey(row.companyName)) && !group.names.some((name) => discountNameKey(name) === discountNameKey(row.companyName))) continue;
      const key = `${row.cycleStart}|${discountNameKey(row.companyName)}`;
      if (!latest.has(key)) latest.set(key, { id: row.id, companyName: row.companyName, discountPerLitre: row.discountPerLitre, cycleStart: row.cycleStart });
    }
    const rows = [...latest.values()];
    const cycles = new Map<string, typeof rows>();
    for (const row of rows) cycles.set(row.cycleStart, [...(cycles.get(row.cycleStart) || []), row]);
    const clash = [...cycles.values()].some((items) => items.length > 1 && new Set(items.map((item) => item.discountPerLitre)).size > 1);
    return clash ? { ...group, discounts: rows } : group;
  });
}

function replacementMap(groups: { names: string[]; chosen: string }[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const group of groups) {
    const chosen = canonicalOwnerCompanyName(group.chosen);
    for (const name of group.names) map.set(ownerKey(name), chosen);
  }
  return map;
}

function replacedName(map: Map<string, string>, value: string | null | undefined): string | null | undefined {
  if (!value) return value;
  return map.get(ownerKey(value)) || value;
}

export async function dismissSimilarNameGroup(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const key = text(input, "groupKey");
  if (!key) throw new OfficeError("Choose the group to dismiss.");
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "UPDATE",
      entity: "OwnerNameDismiss",
      entityId: key,
      module: "TRANSPORT",
      summary: "Dismissed a similar-name group as genuinely different",
    },
  });
}

export async function applySimilarNameGroups(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const listed = await listSimilarNameGroups();
  const chosen = listed
    .filter((group) => text(input, `align_${group.key}`) === "1")
    .map((group) => ({ key: group.key, names: group.names, chosen: text(input, `name_${group.key}`) || group.suggested, discounts: group.discounts }));
  if (!chosen.length) throw new OfficeError("Tick at least one group to align.");
  for (const group of chosen) {
    if (!group.chosen.trim()) throw new OfficeError("Each ticked group needs a name to keep.");
    if (group.discounts && group.discounts.length > 1 && !text(input, `discountKeep_${group.key}`)) {
      throw new OfficeError(`${group.names.join(" and ")} have different fuel discounts. Choose which discount to keep.`);
    }
    if (group.discounts && group.discounts.length > 1 && !group.discounts.some((row) => row.id === text(input, `discountKeep_${group.key}`))) {
      throw new OfficeError("Choose one of the fuel discounts shown for that group.");
    }
  }
  const map = replacementMap(chosen);
  const sources = await loadNameSources();
  const snapshot = {
    trucks: [] as { id: string; before: Record<string, string | null>; after: Record<string, string | null> }[],
    fuel: [] as { id: string; before: { truckOwner: string; truckCompany: string }; after: { truckOwner: string; truckCompany: string } }[],
    fieldLoads: [] as { id: string; before: string; after: string }[],
    loadings: [] as { id: string; before: string }[],
    gateChanges: [] as { id: string; before: string }[],
    deleteRequests: [] as { id: string; before: string }[],
    trips: [] as { id: string; before: string | null }[],
    truckChanges: [] as { id: string; before: { currentOwner: string; proposedOwner: string; proposedCompany: string } }[],
    discounts: [] as { id: string; before: { companyName: string; companyId: string | null; reviewStatus: string; discountPerLitre: number } }[],
    companies: { updated: [] as { id: string; before: string; after: string }[], deleted: [] as { id: string; name: string }[] },
  };
  let changed = 0;
  let auditId = "";
  await prisma.$transaction(async (tx) => {
    for (const truck of sources.trucks) {
      const before = { ownerName: truck.ownerName, ownerOther: truck.ownerOther, transporterName: truck.transporterName, truckCompany: truck.truckCompany };
      const after = {
        ownerName: replacedName(map, truck.ownerName) ?? truck.ownerName,
        ownerOther: replacedName(map, truck.ownerOther) ?? truck.ownerOther,
        transporterName: replacedName(map, truck.transporterName) ?? truck.transporterName,
        truckCompany: replacedName(map, truck.truckCompany) ?? truck.truckCompany,
      };
      if (after.ownerName === before.ownerName && after.ownerOther === before.ownerOther && after.transporterName === before.transporterName && after.truckCompany === before.truckCompany) continue;
      await tx.truck.update({ where: { id: truck.id }, data: after });
      snapshot.trucks.push({ id: truck.id, before, after });
      changed += 1;
    }
    for (const row of sources.fuel) {
      const truckOwner = replacedName(map, row.truckOwner) || row.truckOwner;
      const truckCompany = replacedName(map, row.truckCompany) || row.truckCompany;
      if (truckOwner === row.truckOwner && truckCompany === row.truckCompany) continue;
      const before = { truckOwner: row.truckOwner, truckCompany: row.truckCompany };
      await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner, truckCompany } });
      snapshot.fuel.push({ id: row.id, before, after: { truckOwner, truckCompany } });
      changed += 1;
    }
    for (const row of sources.fieldLoads) {
      const ownerName = replacedName(map, row.ownerName) || row.ownerName;
      if (ownerName === row.ownerName) continue;
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName } });
      snapshot.fieldLoads.push({ id: row.id, before: row.ownerName, after: ownerName });
      changed += 1;
    }
    for (const row of sources.loadings) {
      const transportCompany = replacedName(map, row.transportCompany) || row.transportCompany;
      if (transportCompany === row.transportCompany) continue;
      await tx.fieldLoading.update({ where: { id: row.id }, data: { transportCompany } });
      snapshot.loadings.push({ id: row.id, before: row.transportCompany });
      changed += 1;
    }
    for (const row of sources.gateChanges) {
      const requestedOwnerName = replacedName(map, row.requestedOwnerName) || row.requestedOwnerName;
      if (requestedOwnerName === row.requestedOwnerName) continue;
      await tx.fieldGateTruckChange.update({ where: { id: row.id }, data: { requestedOwnerName } });
      snapshot.gateChanges.push({ id: row.id, before: row.requestedOwnerName });
      changed += 1;
    }
    for (const row of sources.deleteRequests) {
      const truckOwner = replacedName(map, row.truckOwner) || row.truckOwner;
      if (truckOwner === row.truckOwner) continue;
      await tx.tripDeleteRequest.update({ where: { id: row.id }, data: { truckOwner } });
      snapshot.deleteRequests.push({ id: row.id, before: row.truckOwner });
      changed += 1;
    }
    for (const row of sources.trips) {
      const outsideTransporter = replacedName(map, row.outsideTransporter) ?? row.outsideTransporter;
      if (outsideTransporter === row.outsideTransporter) continue;
      await tx.trip.update({ where: { id: row.id }, data: { outsideTransporter } });
      snapshot.trips.push({ id: row.id, before: row.outsideTransporter });
      changed += 1;
    }
    for (const row of sources.truckChanges) {
      const after = {
        currentOwner: replacedName(map, row.currentOwner) || row.currentOwner,
        proposedOwner: replacedName(map, row.proposedOwner) || row.proposedOwner,
        proposedCompany: replacedName(map, row.proposedCompany) || row.proposedCompany,
      };
      if (after.currentOwner === row.currentOwner && after.proposedOwner === row.proposedOwner && after.proposedCompany === row.proposedCompany) continue;
      await tx.tripTruckChange.update({ where: { id: row.id }, data: after });
      snapshot.truckChanges.push({ id: row.id, before: { currentOwner: row.currentOwner, proposedOwner: row.proposedOwner, proposedCompany: row.proposedCompany } });
      changed += 1;
    }
    const touched = sources.companies.filter((company) => map.has(ownerKey(company.name)));
    const kept = new Map<string, { id: string; name: string }>();
    for (const company of touched) {
      const next = map.get(ownerKey(company.name)) || company.name;
      const key = ownerKey(next);
      const survivor = kept.get(key);
      if (!survivor) {
        kept.set(key, { id: company.id, name: company.name });
        continue;
      }
      const preferCurrent = ownerKey(company.name) === key && ownerKey(survivor.name) !== key;
      const winner = preferCurrent ? company : survivor;
      const extra = preferCurrent ? survivor : company;
      kept.set(key, { id: winner.id, name: winner.name });
      const moved = sources.discounts.filter((row) => row.companyId === extra.id);
      for (const row of moved) {
        if (!snapshot.discounts.some((item) => item.id === row.id)) {
          snapshot.discounts.push({ id: row.id, before: { companyName: row.companyName, companyId: row.companyId, reviewStatus: row.reviewStatus, discountPerLitre: row.discountPerLitre } });
        }
      }
      await tx.fuelCompanyDiscount.updateMany({ where: { companyId: extra.id }, data: { companyId: winner.id } });
      await tx.fuelCompany.delete({ where: { id: extra.id } });
      snapshot.companies.deleted.push({ id: extra.id, name: extra.name });
      changed += 1;
    }
    for (const company of kept.values()) {
      const next = map.get(ownerKey(company.name)) || company.name;
      if (company.name === next) continue;
      await tx.fuelCompany.update({ where: { id: company.id }, data: { name: next } });
      snapshot.companies.updated.push({ id: company.id, before: company.name, after: next });
      changed += 1;
    }
    for (const row of sources.discounts) {
      const companyName = map.get(ownerKey(row.companyName)) || row.companyName;
      const group = chosen.find((item) => item.names.some((name) => ownerKey(name) === ownerKey(row.companyName) || discountNameKey(name) === discountNameKey(row.companyName)));
      const chosenDiscount = group ? text(input, `discountKeep_${group.key}`) : "";
      let reviewStatus = row.reviewStatus;
      let discountPerLitre = row.discountPerLitre;
      if (chosenDiscount && row.reviewStatus === "APPROVED" && row.id !== chosenDiscount && group?.discounts?.some((item) => item.id === row.id)) {
        reviewStatus = "REMOVED";
        discountPerLitre = 0;
      }
      const already = snapshot.discounts.find((item) => item.id === row.id);
      if (companyName === row.companyName && reviewStatus === row.reviewStatus && discountPerLitre === row.discountPerLitre && !already) continue;
      const before = already?.before || { companyName: row.companyName, companyId: row.companyId, reviewStatus: row.reviewStatus, discountPerLitre: row.discountPerLitre };
      const current = await tx.fuelCompanyDiscount.findUnique({ where: { id: row.id } });
      await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { companyName, reviewStatus, discountPerLitre } });
      if (!already) snapshot.discounts.push({ id: row.id, before });
      else already.before = before;
      void current;
      changed += 1;
    }
    const audit = await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerNameAlign",
        entityId: "similar-names",
        module: "TRANSPORT",
        summary: `Aligned ${chosen.length} similar-name group${chosen.length === 1 ? "" : "s"} (${changed} records)`,
        before: JSON.parse(JSON.stringify({ snapshot, groups: chosen })),
        after: { groups: chosen, changed },
      },
    });
    auditId = audit.id;
  }, { timeout: 60000, maxWait: 10000 });
  resetFuelCompaniesMemo();
  const { carryDriverMileageLocks } = await import("@/server/driver-mileage-store");
  for (const group of chosen) await carryDriverMileageLocks(group.names, [group.chosen]);
  return { changed, groups: chosen.length, auditId };
}

function stillUsesName(
  name: string,
  trucks: { ownerName?: string | null; ownerOther?: string | null; transporterName?: string | null; truckCompany?: string | null }[],
): boolean {
  return trucks.some((truck) =>
    [truck.ownerName, truck.ownerOther, truck.transporterName, truck.truckCompany].some((value) => namesMatch(value, name)),
  );
}

export async function renameOwnerCompany(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const fromName = text(input, "fromName");
  if (!fromName) throw new OfficeError("Choose the owner or company to rename.");
  if (!isFlaggedOwnerCompanyName(fromName) && text(input, "force") !== "1") {
    throw new OfficeError("That owner or company already has at least 2 names.");
  }
  const typed = text(input, "newName");
  const chosen = text(input, "existingCompany");
  if (typed && chosen) throw new OfficeError("Type a new name, or choose an existing company. Do not do both.");

  const [trucks, companies] = await Promise.all([
    prisma.truck.findMany({ select: truckNameSelect }),
    prisma.fuelCompany.findMany({ select: { name: true } }),
  ]);
  const existingNames = collectExistingOwnerCompanyNames(trucks, companies);
  let targets;
  try {
    targets = resolveRenameTargets({
      fromName,
      newName: text(input, "newName"),
      existingCompany: text(input, "existingCompany"),
      existingNames,
    });
  } catch (error) {
    throw new OfficeError(error instanceof Error ? error.message : "Enter the new full name, or choose an existing company.");
  }
  const namesIssue = renameTargetsIssue(targets);
  if (namesIssue) throw new OfficeError(namesIssue);
  if (!text(input, "existingCompany")) {
    await guardSimilarOwnerNames(actor, [targets.ownerName, targets.companyName], text(input, "confirmSimilar") === "1", [fromName]);
  }
  if (namesMatch(targets.ownerName, fromName) && namesMatch(targets.companyName, fromName)) {
    throw new OfficeError("Enter a different full name for this owner or company.");
  }

  const combineWith = combineTargetName(targets, fromName, existingNames);
  if (combineWith && text(input, "confirmCombine") !== "1") {
    throw new OfficeError(`${combineWith} already exists. Confirm that these trucks will be combined with that owner/company.`);
  }

  const patches = trucks
    .map((truck) => ({ truck, patch: rewriteTruckOwnerCompany(truck, fromName, targets) }))
    .filter((row): row is { truck: (typeof trucks)[number]; patch: NonNullable<ReturnType<typeof rewriteTruckOwnerCompany>> } => Boolean(row.patch));

  const fleetChanges = patches.filter(({ truck, patch }) => fleetClass(truck.truckCompany || truck.ownerCompany) !== fleetClass(patch.truckCompany || patch.ownerCompany));
  if (fleetChanges.length && text(input, "confirmFleet") !== "1") {
    throw new OfficeError("This rename changes Cargoking or Nexus fleet classification. Confirm that change before applying.");
  }

  const [fuelRows, fieldRows, discounts] = await Promise.all([
    prisma.fuelRecord.findMany({ select: { id: true, truckId: true, truckOwner: true, truckCompany: true } }),
    prisma.fieldLoadingTruck.findMany({ select: { id: true, truckId: true, ownerName: true } }),
    prisma.fuelCompanyDiscount.findMany({ select: { id: true, companyId: true, companyName: true, discountPerLitre: true, cycleStart: true, approvedAt: true } }),
  ]);
  const patchByTruck = new Map(patches.map(({ truck }) => [truck.id, truck]));
  const conflicts: string[] = [];
  const genuineConflict = (value: string, truckId: string | null | undefined, nextName: string) => {
    const truck = truckId ? patchByTruck.get(truckId) : null;
    if (!truck || !value.trim()) return false;
    if (namesMatch(value, fromName) || namesMatch(value, nextName)) return false;
    if (namesMatch(value, truck.ownerName) || namesMatch(value, truck.truckCompany) || namesMatch(value, truck.transporterName) || namesMatch(value, truck.ownerOther)) return false;
    return true;
  };
  for (const row of fuelRows) {
    if (genuineConflict(row.truckOwner, row.truckId, targets.ownerName)) conflicts.push(`Fuel record ${row.id} owner "${row.truckOwner}"`);
    if (genuineConflict(row.truckCompany, row.truckId, targets.companyName)) conflicts.push(`Fuel record ${row.id} company "${row.truckCompany}"`);
  }
  for (const row of fieldRows) {
    if (genuineConflict(row.ownerName, row.truckId, targets.ownerName) || genuineConflict(row.ownerName, row.truckId, targets.companyName)) {
      if (row.ownerName.trim() && !namesMatch(row.ownerName, fromName) && !namesMatch(row.ownerName, targets.ownerName) && !namesMatch(row.ownerName, targets.companyName)) {
        const truck = row.truckId ? patchByTruck.get(row.truckId) : null;
        if (truck && !namesMatch(row.ownerName, truck.ownerName) && !namesMatch(row.ownerName, truck.truckCompany)) {
          conflicts.push(`Field Loading ${row.id} owner "${row.ownerName}"`);
        }
      }
    }
  }
  const conflictChoice = "align";

  const fromDiscounts = discounts.filter((row) => namesMatch(row.companyName, fromName));
  const targetDiscounts = discounts.filter((row) => namesMatch(row.companyName, targets.companyName) && !namesMatch(row.companyName, fromName));
  if (fromDiscounts.length && targetDiscounts.length && !text(input, "discountKeep")) {
    throw new OfficeError(`${fromName} and ${targets.companyName} both have fuel discounts. Choose which discount to keep.`);
  }

  const snapshot = {
    trucks: [] as { id: string; before: Record<string, unknown>; after: Record<string, unknown> }[],
    fuel: [] as { id: string; before: { truckOwner: string; truckCompany: string }; after: { truckOwner: string; truckCompany: string } }[],
    fieldLoads: [] as { id: string; before: string; after: string }[],
    discounts: [] as { id: string; before: { companyName: string; companyId: string | null }; after: { companyName: string; companyId: string | null } }[],
    companies: { created: [] as string[], deleted: [] as { id: string; name: string }[] },
  };

  let auditId = "";
  await prisma.$transaction(async (tx) => {
    for (const { truck, patch } of patches) {
      const fresh = await tx.truck.findUnique({ where: { id: truck.id } });
      if (!fresh || !rewriteTruckOwnerCompany(fresh, fromName, targets)) {
        throw new OfficeError(`Truck ${truck.registration} changed while this rename was running. Reload and try again.`);
      }
      await tx.truck.update({ where: { id: truck.id }, data: patch });
      snapshot.trucks.push({
        id: truck.id,
        before: { ownerName: truck.ownerName, truckCompany: truck.truckCompany, ownerOther: truck.ownerOther, transporterName: truck.transporterName, ownerCompany: truck.ownerCompany },
        after: patch,
      });
    }

    const renamedTrucks = new Map(patches.map(({ truck, patch }) => [truck.id, { ...truck, ...patch }]));
    for (const row of fuelRows) {
      const truck = row.truckId ? renamedTrucks.get(row.truckId) : null;
      const identity = truck ? registeredTruckIdentity(truck) : { owner: targets.ownerName, company: targets.companyName };
      const nextOwner = nextLinkedValue(row.truckOwner, fromName, targets.ownerName, identity.owner, conflictChoice);
      const nextCompany = nextLinkedValue(row.truckCompany, fromName, targets.companyName, identity.company, conflictChoice);
      if (nextOwner === row.truckOwner && nextCompany === row.truckCompany) continue;
      if (!truck && linkedNameDecision(row.truckOwner, fromName, targets.ownerName) === "keep" && linkedNameDecision(row.truckCompany, fromName, targets.companyName) === "keep") continue;
      if (!truck && !namesMatch(row.truckOwner, fromName) && !namesMatch(row.truckCompany, fromName) && row.truckOwner && row.truckCompany) continue;
      const beforeFuel = { truckOwner: row.truckOwner, truckCompany: row.truckCompany };
      await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner: nextOwner, truckCompany: nextCompany } });
      snapshot.fuel.push({ id: row.id, before: beforeFuel, after: { truckOwner: nextOwner, truckCompany: nextCompany } });
    }

    for (const row of fieldRows) {
      const truck = row.truckId ? renamedTrucks.get(row.truckId) : null;
      const identity = truck ? registeredTruckIdentity(truck) : { owner: targets.ownerName, company: targets.companyName };
      const decisionOwner = linkedNameDecision(row.ownerName, fromName, targets.ownerName);
      const decisionCompany = linkedNameDecision(row.ownerName, fromName, targets.companyName);
      let next = row.ownerName;
      if (decisionOwner === "rename" || decisionCompany === "rename") next = decisionOwner === "rename" ? targets.ownerName : targets.companyName;
      else if (!row.ownerName.trim() && truck) next = identity.owner;
      else if ((decisionOwner === "conflict" && decisionCompany === "conflict") && conflictChoice === "align" && truck) next = identity.owner;
      if (next === row.ownerName) continue;
      const beforeOwner = row.ownerName;
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: next } });
      snapshot.fieldLoads.push({ id: row.id, before: beforeOwner, after: next });
    }

    await renameMatchingText(tx, fromName, targets);

    for (const name of [targets.companyName, targets.ownerName]) {
      if (!name) continue;
      const companiesNow = await tx.fuelCompany.findMany({ select: { id: true, name: true } });
      const existing = companiesNow.find((row) => namesMatch(row.name, name));
      if (!existing) {
        const stored = storeOwnerName(name);
        await tx.fuelCompany.create({ data: { name: stored } });
        snapshot.companies.created.push(stored);
      }
    }
    const surviving = (await tx.fuelCompany.findMany({ select: { id: true, name: true } })).find((row) => namesMatch(row.name, targets.companyName));
    const keep = text(input, "discountKeep");
    for (const row of discounts) {
      const fromSide = namesMatch(row.companyName, fromName);
      const targetSide = namesMatch(row.companyName, targets.companyName);
      if (!fromSide && !targetSide) continue;
      if (fromDiscounts.length && targetDiscounts.length) {
        if (keep === "target" && fromSide) {
          await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { reviewStatus: "REMOVED", discountPerLitre: 0 } });
          continue;
        }
        if (keep === "from" && targetSide && !fromSide) {
          await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { reviewStatus: "REMOVED", discountPerLitre: 0 } });
          continue;
        }
      }
      if (fromSide) {
        const beforeDiscount = { companyName: row.companyName, companyId: row.companyId };
        const after = { companyName: targets.companyName, companyId: surviving?.id || row.companyId };
        await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: after });
        snapshot.discounts.push({ id: row.id, before: beforeDiscount, after });
      } else if (surviving && row.companyId !== surviving.id) {
        await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { companyId: surviving.id } });
      }
    }

    const remaining = await tx.truck.findMany({ select: { ownerName: true, ownerOther: true, transporterName: true, truckCompany: true } });
    const storedCompanies = await tx.fuelCompany.findMany({ select: { id: true, name: true } });
    for (const company of storedCompanies) {
      if (namesMatch(company.name, fromName) && !stillUsesName(fromName, remaining) && !namesMatch(company.name, targets.companyName) && !namesMatch(company.name, targets.ownerName)) {
        await tx.fuelCompany.delete({ where: { id: company.id } });
        snapshot.companies.deleted.push({ id: company.id, name: company.name });
      }
    }

    const audit = await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerRename",
        entityId: fromName,
        module: "TRANSPORT",
        summary: `Renamed owner/company ${fromName} to ${targets.ownerName === targets.companyName ? targets.ownerName : `${targets.ownerName} / ${targets.companyName}`} on ${patches.length} truck${patches.length === 1 ? "" : "s"}`.slice(0, 500),
        before: JSON.parse(JSON.stringify({ fromName, snapshot })),
        after: { ownerName: targets.ownerName, companyName: targets.companyName, combinedWith: combineWith, conflictChoice: "align", alignedRecords: conflicts.length, discountKeep: text(input, "discountKeep") || null },
      },
    });
    auditId = audit.id;
  }, { timeout: 60000, maxWait: 10000 });

  resetFuelCompaniesMemo();
  const { carryDriverMileageLocks } = await import("@/server/driver-mileage-store");
  await carryDriverMileageLocks([fromName], [targets.ownerName, targets.companyName]);
  return { trucks: patches.length, ownerName: targets.ownerName, companyName: targets.companyName, combinedWith: combineWith, auditId, conflicts: conflicts.length };
}

function nextLinkedValue(current: string, fromName: string, nextName: string, registered: string, conflictChoice: string): string {
  const decision = linkedNameDecision(current, fromName, nextName);
  if (decision === "rename") return nextName;
  if (decision === "fill") return registered || nextName;
  if (decision === "conflict" && conflictChoice === "align") return registered || nextName;
  return current;
}

async function renameMatchingText(tx: PrismaTx, fromName: string, targets: { ownerName: string; companyName: string }) {
  const loadings = await tx.fieldLoading.findMany({ select: { id: true, transportCompany: true } });
  for (const row of loadings) {
    if (namesMatch(row.transportCompany, fromName)) await tx.fieldLoading.update({ where: { id: row.id }, data: { transportCompany: targets.companyName } });
  }
  const gateChanges = await tx.fieldGateTruckChange.findMany({ select: { id: true, requestedOwnerName: true } });
  for (const row of gateChanges) {
    if (namesMatch(row.requestedOwnerName, fromName)) await tx.fieldGateTruckChange.update({ where: { id: row.id }, data: { requestedOwnerName: targets.ownerName } });
  }
  const deleteRequests = await tx.tripDeleteRequest.findMany({ select: { id: true, truckOwner: true } });
  for (const row of deleteRequests) {
    if (namesMatch(row.truckOwner, fromName)) await tx.tripDeleteRequest.update({ where: { id: row.id }, data: { truckOwner: targets.ownerName } });
  }
  const trips = await tx.trip.findMany({ select: { id: true, outsideTransporter: true } });
  for (const row of trips) {
    if (namesMatch(row.outsideTransporter, fromName)) await tx.trip.update({ where: { id: row.id }, data: { outsideTransporter: targets.companyName || targets.ownerName } });
  }
  const truckChanges = await tx.tripTruckChange.findMany({ select: { id: true, currentOwner: true, proposedOwner: true, proposedCompany: true } });
  for (const row of truckChanges) {
    const data: { currentOwner?: string; proposedOwner?: string; proposedCompany?: string } = {};
    if (namesMatch(row.currentOwner, fromName)) data.currentOwner = targets.ownerName;
    if (namesMatch(row.proposedOwner, fromName)) data.proposedOwner = targets.ownerName;
    if (namesMatch(row.proposedCompany, fromName)) data.proposedCompany = targets.companyName;
    if (data.currentOwner || data.proposedOwner || data.proposedCompany) await tx.tripTruckChange.update({ where: { id: row.id }, data });
  }
}

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function undoOwnerCompanyRename(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const auditId = text(input, "auditId");
  const audit = auditId ? await prisma.auditLog.findUnique({ where: { id: auditId } }) : null;
  if (!audit || audit.entity !== "OwnerRename") throw new OfficeError("That rename could not be found.", 404);
  const before = audit.before as { fromName?: string; snapshot?: {
    trucks: { id: string; before: Record<string, string | null>; after: Record<string, string | null> }[];
    fuel: { id: string; before: { truckOwner: string; truckCompany: string }; after: { truckOwner: string; truckCompany: string } }[];
    fieldLoads: { id: string; before: string; after: string }[];
    discounts: { id: string; before: { companyName: string; companyId: string | null }; after: { companyName: string; companyId: string | null } }[];
    companies: { created: string[]; deleted: { id: string; name: string }[] };
  } } | null;
  const snapshot = before?.snapshot;
  if (!snapshot) throw new OfficeError("That rename does not have enough detail to undo.");

  const conflicts: string[] = [];
  for (const row of snapshot.trucks) {
    const current = await prisma.truck.findUnique({ where: { id: row.id } });
    if (!current) conflicts.push(`Truck ${row.id} is missing`);
    else if ((current.ownerName || "") !== (row.after.ownerName || "") || (current.truckCompany || "") !== (row.after.truckCompany || "")) {
      conflicts.push(`Truck ${current.registration} was edited after the rename`);
    }
  }
  if (conflicts.length && text(input, "confirmUndo") !== "1") {
    throw new OfficeError(`${conflicts.join(". ")}. Confirm undo only if you still want to restore the earlier names.`);
  }

  await prisma.$transaction(async (tx) => {
    for (const row of snapshot.trucks) {
      await tx.truck.update({ where: { id: row.id }, data: row.before });
    }
    for (const row of snapshot.fuel) {
      const current = await tx.fuelRecord.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (current.truckOwner !== row.after.truckOwner || current.truckCompany !== row.after.truckCompany) {
        if (text(input, "confirmUndo") !== "1") throw new OfficeError("A fuel record changed after the rename. Confirm undo to restore the earlier names anyway.");
      }
      await tx.fuelRecord.update({ where: { id: row.id }, data: row.before });
    }
    for (const row of snapshot.fieldLoads) {
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: row.before } });
    }
    for (const row of snapshot.discounts) {
      await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: row.before });
    }
    for (const name of snapshot.companies.created) {
      const company = await tx.fuelCompany.findUnique({ where: { name } });
      if (company) await tx.fuelCompany.delete({ where: { id: company.id } });
    }
    for (const company of snapshot.companies.deleted) {
      await tx.fuelCompany.upsert({ where: { name: company.name }, update: {}, create: { name: company.name } });
    }
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerRename",
        entityId: audit.id,
        module: "TRANSPORT",
        summary: `Undid owner/company rename ${before?.fromName || ""}`.slice(0, 500),
        before: audit.after ?? undefined,
        after: audit.before ?? undefined,
      },
    });
  }, { timeout: 60000, maxWait: 10000 });
  resetFuelCompaniesMemo();
  return { undone: snapshot.trucks.length };
}

export async function alignCleanupRecord(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const truck = await prisma.truck.findUnique({ where: { id: text(input, "id") } });
  if (!truck) throw new OfficeError("Truck not found", 404);
  const identity = registeredTruckIdentity(truck);
  const source = text(input, "source");
  const recordId = text(input, "recordId");
  if (source === "Fuel record" && recordId) {
    const row = await prisma.fuelRecord.findUnique({ where: { id: recordId } });
    if (!row) throw new OfficeError("Fuel record not found", 404);
    await prisma.fuelRecord.update({ where: { id: row.id }, data: { truckOwner: identity.owner, truckCompany: identity.company } });
  } else if (source === "Field Loading" && recordId) {
    const row = await prisma.fieldLoadingTruck.findUnique({ where: { id: recordId } });
    if (!row) throw new OfficeError("Field Loading record not found", 404);
    await prisma.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: identity.owner, truckId: truck.id } });
  } else {
    throw new OfficeError("Choose the record to align with the registered truck.");
  }
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Truck",
    entityId: truck.id,
    module: "TRANSPORT",
    summary: `Aligned ${source} ${recordId} to registered owner ${identity.owner} / ${identity.company} on truck ${truck.registration}`,
  });
  return truck;
}

export async function recentOwnerRenames() {
  return prisma.auditLog.findMany({
    where: { entity: "OwnerRename", summary: { startsWith: "Renamed owner/company" } },
    orderBy: { at: "desc" },
    take: 8,
    select: { id: true, summary: true, at: true },
  });
}

export async function truckLinkSummary(truckId: string) {
  const [trips, fuel, fieldLoads, delays] = await Promise.all([
    prisma.trip.count({ where: { truckId, deletedAt: null } }),
    prisma.fuelRecord.count({ where: { truckId } }),
    prisma.fieldLoadingTruck.count({ where: { truckId } }),
    prisma.truckDelay.count({ where: { truckId } }),
  ]);
  return { trips, fuel, fieldLoads, delays, linked: trips + fuel + fieldLoads + delays };
}

function linkedMessage(registration: string, links: { trips: number; fuel: number; fieldLoads: number; delays: number }): string {
  const parts = [
    links.trips ? `${links.trips} trip${links.trips === 1 ? "" : "s"}` : "",
    links.fuel ? `${links.fuel} fuel record${links.fuel === 1 ? "" : "s"}` : "",
    links.fieldLoads ? `${links.fieldLoads} field loading${links.fieldLoads === 1 ? "" : "s"}` : "",
    links.delays ? `${links.delays} delay record${links.delays === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return `Truck ${registration} is linked to ${parts.join(", ")}. Archive it, or merge it into the truck that should keep this plate, so those records stay intact.`;
}

export async function editCleanupTruck(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const id = text(input, "id");
  const truck = id ? await prisma.truck.findUnique({ where: { id } }) : null;
  if (!truck) throw new OfficeError("Truck not found", 404);
  const ownerName = canonicalOwnerCompanyName(text(input, "ownerName") || text(input, "truckCompany"));
  const truckCompany = canonicalOwnerCompanyName(text(input, "truckCompany") || ownerName);
  if (!ownerName && !truckCompany) throw new OfficeError("Truck Owner and Truck Company are required");
  const mapped = fleetOwnerFromCompany(truckCompany);
  const namesIssue = truckOwnerFieldsIssue({
    ownerName,
    ownerCompany: mapped.ownerCompany,
    ownerOther: mapped.ownerOther,
    truckCompany,
    transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName),
  });
  if (namesIssue) throw new OfficeError(namesIssue);
  const currentNames = [truck.ownerName || "", truck.truckCompany || "", truck.transporterName || "", truck.ownerOther || ""];
  const changedNames = [ownerName, truckCompany].filter((name) => !currentNames.some((current) => ownerKey(current) === ownerKey(name)));
  await guardSimilarOwnerNames(actor, changedNames, text(input, "confirmSimilar") === "1", currentNames);
  const plate = normalizeTruckPlate(text(input, "registration") || text(input, "truckNumber") || truck.registration);
  if (!plate) throw new OfficeError("Truck Number is required");
  const clash = findTruckByPlate(
    await prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true } }),
    plate,
    truck.id,
  );
  if (clash) throw new OfficeError(duplicateTruckMessage(clash.registration, registeredTruckOwner(clash)));
  await rememberFuelCompany(truckCompany);
  const previous = registeredTruckIdentity(truck);
  const nextIdentity = registeredTruckIdentity({ ownerName, truckCompany, transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName), ownerOther: mapped.ownerOther, ownerCompany: mapped.ownerCompany });
  const ownerChanged = !sameOwnerName(previous.owner, nextIdentity.owner) || !sameOwnerName(previous.company, nextIdentity.company);
  const syncHistory = text(input, "syncHistory") === "yes";
  const saved = await prisma.$transaction(async (tx) => {
    const updated = await tx.truck.update({
      where: { id: truck.id },
      data: {
        registration: plate,
        ownerName,
        truckCompany,
        ownerCompany: mapped.ownerCompany,
        ownerOther: mapped.ownerOther,
        ownFleet: mapped.ownerCompany === "CARGOKING",
        transporterName: ownerLabel(mapped.ownerCompany, mapped.ownerOther, ownerName),
        trailerPlate: text(input, "trailerPlate") ? normalizeTruckPlate(text(input, "trailerPlate")) : truck.trailerPlate,
        chassisNumber: text(input, "chassisNumber") || truck.chassisNumber,
      },
    });
    if (ownerChanged && syncHistory) {
      const next = registeredTruckIdentity(updated);
      const fuel = await tx.fuelRecord.findMany({ where: { truckId: truck.id }, select: { id: true } });
      for (const row of fuel) await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner: next.owner, truckCompany: next.company } });
      const loads = await tx.fieldLoadingTruck.findMany({ where: { truckId: truck.id }, select: { id: true } });
      for (const row of loads) await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: next.owner } });
    }
    await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `Cleanup edit for truck ${updated.registration}${ownerChanged && syncHistory ? " and its past records" : ""}` }, tx);
    return updated;
  });
  return saved;
}

export async function archiveCleanupTruck(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const truck = await prisma.truck.findUnique({ where: { id: text(input, "id") } });
  if (!truck) throw new OfficeError("Truck not found", 404);
  const saved = await prisma.truck.update({ where: { id: truck.id }, data: { status: "INACTIVE" } });
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `Archived truck ${truck.registration} from cleanup` });
  return saved;
}

export async function mergeCleanupTruck(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const source = await prisma.truck.findUnique({ where: { id: text(input, "id") } });
  const targetId = text(input, "mergeIntoId");
  const target = targetId ? await prisma.truck.findUnique({ where: { id: targetId } }) : null;
  if (!source) throw new OfficeError("Truck not found", 404);
  if (!target) throw new OfficeError("Choose the truck that should keep these records");
  if (source.id === target.id) throw new OfficeError("Choose a different truck to merge into");
  await prisma.$transaction([
    prisma.trip.updateMany({ where: { truckId: source.id }, data: { truckId: target.id } }),
    prisma.fuelRecord.updateMany({ where: { truckId: source.id }, data: { truckId: target.id } }),
    prisma.fieldLoadingTruck.updateMany({ where: { truckId: source.id }, data: { truckId: target.id, plate: target.registration, ownerName: truckOwnerName(target) } }),
    prisma.truckDelay.updateMany({ where: { truckId: source.id }, data: { truckId: target.id } }),
    prisma.truck.delete({ where: { id: source.id } }),
  ]);
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "Truck",
    entityId: source.id,
    module: "TRANSPORT",
    summary: `Merged truck ${source.registration} into ${target.registration}`,
  });
  return target;
}

export async function deleteCleanupTruck(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const truck = await prisma.truck.findUnique({ where: { id: text(input, "id") } });
  if (!truck) throw new OfficeError("Truck not found", 404);
  if (text(input, "mode") === "archive") return archiveCleanupTruck(actor, input);
  if (text(input, "mode") === "merge") return mergeCleanupTruck(actor, input);
  const links = await truckLinkSummary(truck.id);
  if (links.linked) throw new OfficeError(linkedMessage(truck.registration, links));
  await prisma.truck.delete({ where: { id: truck.id } });
  await writeAudit({ userId: actor.id, action: "DELETE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `Deleted truck ${truck.registration} from cleanup` });
  return truck;
}

type NameHit = { value: string };

function chooseCanonicalName(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    const stored = storeOwnerName(value);
    if (!stored) continue;
    counts.set(stored, (counts.get(stored) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].replace(/[^A-Z0-9]/g, "").length - b[0].replace(/[^A-Z0-9]/g, "").length || a[0].localeCompare(b[0]))[0]?.[0] || "";
}

async function loadNameSources() {
  const [trucks, fuel, fieldLoads, loadings, gateChanges, deleteRequests, trips, truckChanges, discounts, companies] = await Promise.all([
    prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerOther: true, transporterName: true, truckCompany: true } }),
    prisma.fuelRecord.findMany({ select: { id: true, truckOwner: true, truckCompany: true } }),
    prisma.fieldLoadingTruck.findMany({ select: { id: true, ownerName: true } }),
    prisma.fieldLoading.findMany({ select: { id: true, transportCompany: true } }),
    prisma.fieldGateTruckChange.findMany({ select: { id: true, requestedOwnerName: true } }),
    prisma.tripDeleteRequest.findMany({ select: { id: true, truckOwner: true } }),
    prisma.trip.findMany({ select: { id: true, outsideTransporter: true } }),
    prisma.tripTruckChange.findMany({ select: { id: true, currentOwner: true, proposedOwner: true, proposedCompany: true } }),
    prisma.fuelCompanyDiscount.findMany({ select: { id: true, companyId: true, companyName: true, cycleStart: true, approvedAt: true, reviewStatus: true, discountPerLitre: true } }),
    prisma.fuelCompany.findMany({ select: { id: true, name: true } }),
  ]);
  return { trucks, fuel, fieldLoads, loadings, gateChanges, deleteRequests, trips, truckChanges, discounts, companies };
}

function canonicalMap(values: string[]): Map<string, string> {
  const groups = new Map<string, string[]>();
  for (const value of values) {
    const key = ownerKey(value);
    if (!key) continue;
    const list = groups.get(key) || [];
    list.push(value);
    groups.set(key, list);
  }
  const map = new Map<string, string>();
  for (const [key, list] of groups) map.set(key, chooseCanonicalName(list));
  return map;
}

function mappedName(map: Map<string, string>, value: string | null | undefined): string {
  const raw = (value || "").trim();
  if (!raw) return "";
  return map.get(ownerKey(raw)) || storeOwnerName(raw);
}

export async function previewOwnerNameCleanup() {
  const sources = await loadNameSources();
  const values = [
    ...sources.trucks.flatMap((row) => [row.ownerName, row.ownerOther, row.transporterName, row.truckCompany]),
    ...sources.fuel.flatMap((row) => [row.truckOwner, row.truckCompany]),
    ...sources.fieldLoads.map((row) => row.ownerName),
    ...sources.loadings.map((row) => row.transportCompany),
    ...sources.gateChanges.map((row) => row.requestedOwnerName),
    ...sources.deleteRequests.map((row) => row.truckOwner),
    ...sources.trips.map((row) => row.outsideTransporter),
    ...sources.truckChanges.flatMap((row) => [row.currentOwner, row.proposedOwner, row.proposedCompany]),
    ...sources.discounts.map((row) => row.companyName),
    ...sources.companies.map((row) => row.name),
  ].filter((value): value is string => Boolean(value && value.trim()));
  const map = canonicalMap(values);
  const changes = values.filter((value) => value !== mappedName(map, value)).length;
  const duplicateCompanies = sources.companies.filter((row, index) => sources.companies.some((other, otherIndex) => otherIndex !== index && ownerKey(other.name) === ownerKey(row.name))).length;
  const discountCollisions: string[] = [];
  const seen = new Map<string, string>();
  for (const row of sources.discounts.filter((item) => item.reviewStatus === "APPROVED")) {
    const key = `${row.cycleStart}|${ownerKey(row.companyName)}`;
    const previous = seen.get(key);
    if (previous && previous !== row.id) discountCollisions.push(`${mappedName(map, row.companyName)} in ${row.cycleStart}`);
    else seen.set(key, row.id);
  }
  return { changes, duplicateCompanies, discountCollisions: [...new Set(discountCollisions)], names: map.size };
}

export async function applyOwnerNameCleanup(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  if (text(input, "confirmNormalize") !== "1") throw new OfficeError("Confirm that existing owner and company names will be converted to capitals and exact duplicates joined.");
  const preview = await previewOwnerNameCleanup();
  if (!preview.changes && !preview.duplicateCompanies) return { changed: 0, auditId: "" };
  const sources = await loadNameSources();
  const values = [
    ...sources.trucks.flatMap((row) => [row.ownerName, row.ownerOther, row.transporterName, row.truckCompany]),
    ...sources.fuel.flatMap((row) => [row.truckOwner, row.truckCompany]),
    ...sources.fieldLoads.map((row) => row.ownerName),
    ...sources.loadings.map((row) => row.transportCompany),
    ...sources.gateChanges.map((row) => row.requestedOwnerName),
    ...sources.deleteRequests.map((row) => row.truckOwner),
    ...sources.trips.map((row) => row.outsideTransporter),
    ...sources.truckChanges.flatMap((row) => [row.currentOwner, row.proposedOwner, row.proposedCompany]),
    ...sources.discounts.map((row) => row.companyName),
    ...sources.companies.map((row) => row.name),
  ].filter((value): value is string => Boolean(value && value.trim()));
  const map = canonicalMap(values);
  const snapshot = {
    trucks: [] as { id: string; before: Record<string, string | null>; after: Record<string, string | null> }[],
    fuel: [] as { id: string; before: { truckOwner: string; truckCompany: string }; after: { truckOwner: string; truckCompany: string } }[],
    fieldLoads: [] as { id: string; before: string; after: string }[],
    loadings: [] as { id: string; before: string }[],
    gateChanges: [] as { id: string; before: string }[],
    deleteRequests: [] as { id: string; before: string }[],
    trips: [] as { id: string; before: string | null }[],
    truckChanges: [] as { id: string; before: { currentOwner: string; proposedOwner: string; proposedCompany: string } }[],
    discounts: [] as { id: string; before: { companyName: string; companyId: string | null; reviewStatus: string; discountPerLitre: number } }[],
    companies: { updated: [] as { id: string; before: string; after: string }[], deleted: [] as { id: string; name: string }[] },
  };
  let auditId = "";
  let changed = 0;
  await prisma.$transaction(async (tx) => {
    for (const truck of sources.trucks) {
      const before = { ownerName: truck.ownerName, ownerOther: truck.ownerOther, transporterName: truck.transporterName, truckCompany: truck.truckCompany };
      const after = {
        ownerName: truck.ownerName ? mappedName(map, truck.ownerName) : truck.ownerName,
        ownerOther: truck.ownerOther ? mappedName(map, truck.ownerOther) : truck.ownerOther,
        transporterName: truck.transporterName ? mappedName(map, truck.transporterName) : truck.transporterName,
        truckCompany: truck.truckCompany ? mappedName(map, truck.truckCompany) : truck.truckCompany,
      };
      if (after.ownerName === before.ownerName && after.ownerOther === before.ownerOther && after.transporterName === before.transporterName && after.truckCompany === before.truckCompany) continue;
      await tx.truck.update({ where: { id: truck.id }, data: after });
      snapshot.trucks.push({ id: truck.id, before, after });
      changed += 1;
    }
    for (const row of sources.fuel) {
      const truckOwner = mappedName(map, row.truckOwner) || row.truckOwner;
      const truckCompany = mappedName(map, row.truckCompany) || row.truckCompany;
      if (truckOwner === row.truckOwner && truckCompany === row.truckCompany) continue;
      await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner, truckCompany } });
      snapshot.fuel.push({ id: row.id, before: { truckOwner: row.truckOwner, truckCompany: row.truckCompany }, after: { truckOwner, truckCompany } });
      changed += 1;
    }
    for (const row of sources.fieldLoads) {
      const ownerName = row.ownerName ? mappedName(map, row.ownerName) : row.ownerName;
      if (ownerName === row.ownerName) continue;
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName } });
      snapshot.fieldLoads.push({ id: row.id, before: row.ownerName, after: ownerName });
      changed += 1;
    }
    for (const row of sources.loadings) {
      const transportCompany = row.transportCompany ? mappedName(map, row.transportCompany) : row.transportCompany;
      if (transportCompany === row.transportCompany) continue;
      await tx.fieldLoading.update({ where: { id: row.id }, data: { transportCompany } });
      snapshot.loadings.push({ id: row.id, before: row.transportCompany });
      changed += 1;
    }
    for (const row of sources.gateChanges) {
      const requestedOwnerName = row.requestedOwnerName ? mappedName(map, row.requestedOwnerName) : row.requestedOwnerName;
      if (requestedOwnerName === row.requestedOwnerName) continue;
      await tx.fieldGateTruckChange.update({ where: { id: row.id }, data: { requestedOwnerName } });
      snapshot.gateChanges.push({ id: row.id, before: row.requestedOwnerName });
      changed += 1;
    }
    for (const row of sources.deleteRequests) {
      const truckOwner = row.truckOwner ? mappedName(map, row.truckOwner) : row.truckOwner;
      if (truckOwner === row.truckOwner) continue;
      await tx.tripDeleteRequest.update({ where: { id: row.id }, data: { truckOwner } });
      snapshot.deleteRequests.push({ id: row.id, before: row.truckOwner });
      changed += 1;
    }
    for (const row of sources.trips) {
      const outsideTransporter = row.outsideTransporter ? mappedName(map, row.outsideTransporter) : row.outsideTransporter;
      if (outsideTransporter === row.outsideTransporter) continue;
      await tx.trip.update({ where: { id: row.id }, data: { outsideTransporter } });
      snapshot.trips.push({ id: row.id, before: row.outsideTransporter });
      changed += 1;
    }
    for (const row of sources.truckChanges) {
      const after = {
        currentOwner: row.currentOwner ? mappedName(map, row.currentOwner) : row.currentOwner,
        proposedOwner: row.proposedOwner ? mappedName(map, row.proposedOwner) : row.proposedOwner,
        proposedCompany: row.proposedCompany ? mappedName(map, row.proposedCompany) : row.proposedCompany,
      };
      if (after.currentOwner === row.currentOwner && after.proposedOwner === row.proposedOwner && after.proposedCompany === row.proposedCompany) continue;
      await tx.tripTruckChange.update({ where: { id: row.id }, data: after });
      snapshot.truckChanges.push({ id: row.id, before: { currentOwner: row.currentOwner, proposedOwner: row.proposedOwner, proposedCompany: row.proposedCompany } });
      changed += 1;
    }

    const companyByKey = new Map<string, { id: string; name: string }>();
    for (const company of sources.companies) {
      const key = ownerKey(company.name);
      const canonical = mappedName(map, company.name);
      const kept = companyByKey.get(key);
      if (!kept) {
        companyByKey.set(key, company);
        continue;
      }
      const keepCurrent = kept.name === canonical || (company.name !== canonical && kept.name === storeOwnerName(kept.name));
      const survivor = keepCurrent ? kept : company;
      const extra = keepCurrent ? company : kept;
      companyByKey.set(key, survivor);
      await tx.fuelCompanyDiscount.updateMany({ where: { companyId: extra.id }, data: { companyId: survivor.id } });
      await tx.fuelCompany.delete({ where: { id: extra.id } });
      snapshot.companies.deleted.push({ id: extra.id, name: extra.name });
      changed += 1;
    }
    for (const company of companyByKey.values()) {
      const canonical = mappedName(map, company.name);
      if (company.name === canonical) continue;
      const clash = [...companyByKey.values()].find((row) => row.id !== company.id && row.name === canonical);
      if (clash) continue;
      await tx.fuelCompany.update({ where: { id: company.id }, data: { name: canonical } });
      snapshot.companies.updated.push({ id: company.id, before: company.name, after: canonical });
      company.name = canonical;
      changed += 1;
    }

    const keptDiscount = new Map<string, { id: string; approvedAt: Date }>();
    for (const row of [...sources.discounts].sort((a, b) => b.approvedAt.getTime() - a.approvedAt.getTime())) {
      const companyName = mappedName(map, row.companyName);
      const company = companyByKey.get(ownerKey(companyName));
      const before = { companyName: row.companyName, companyId: row.companyId, reviewStatus: row.reviewStatus, discountPerLitre: row.discountPerLitre };
      let reviewStatus = row.reviewStatus;
      let discountPerLitre = row.discountPerLitre;
      if (row.reviewStatus === "APPROVED") {
        const key = `${row.cycleStart}|${ownerKey(companyName)}`;
        if (keptDiscount.has(key)) {
          reviewStatus = "REMOVED";
          discountPerLitre = 0;
        } else {
          keptDiscount.set(key, { id: row.id, approvedAt: row.approvedAt });
        }
      }
      if (companyName === row.companyName && (company?.id || null) === row.companyId && reviewStatus === row.reviewStatus && discountPerLitre === row.discountPerLitre) continue;
      await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { companyName, companyId: company?.id || row.companyId, reviewStatus, discountPerLitre } });
      snapshot.discounts.push({ id: row.id, before });
      changed += 1;
    }

    const audit = await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerNameNormalize",
        entityId: "owner-names",
        module: "TRANSPORT",
        summary: `Converted owner and company names to capitals and joined exact duplicates (${changed} records)`,
        before: JSON.parse(JSON.stringify({ snapshot })),
        after: { changed, discountCollisions: preview.discountCollisions },
      },
    });
    auditId = audit.id;
  }, { timeout: 60000, maxWait: 10000 });
  resetFuelCompaniesMemo();
  return { changed, auditId };
}

export async function undoOwnerNameCleanup(actor: Principal, input: Record<string, string>) {
  assertAdmin(actor);
  const audit = text(input, "auditId") ? await prisma.auditLog.findUnique({ where: { id: text(input, "auditId") } }) : null;
  if (!audit || (audit.entity !== "OwnerNameNormalize" && audit.entity !== "OwnerNameAlign")) throw new OfficeError("That name conversion could not be found.", 404);
  const alreadyUndone = await prisma.auditLog.findFirst({ where: { entityId: audit.id, summary: { startsWith: "Undid " } } });
  if (alreadyUndone) throw new OfficeError("That action was already undone.");
  const snapshot = (audit.before as { snapshot?: {
    trucks: { id: string; before: Record<string, string | null> }[];
    fuel: { id: string; before: { truckOwner: string; truckCompany: string } }[];
    fieldLoads: { id: string; before: string }[];
    loadings: { id: string; before: string }[];
    gateChanges: { id: string; before: string }[];
    deleteRequests: { id: string; before: string }[];
    trips: { id: string; before: string | null }[];
    truckChanges: { id: string; before: { currentOwner: string; proposedOwner: string; proposedCompany: string } }[];
    discounts: { id: string; before: { companyName: string; companyId: string | null; reviewStatus: string; discountPerLitre: number } }[];
    companies: { updated: { id: string; before: string; after: string }[]; deleted: { id: string; name: string }[] };
  } } | null)?.snapshot;
  if (!snapshot) throw new OfficeError("That name conversion does not have enough detail to undo.");
  const confirmUndo = text(input, "confirmUndo") === "1";
  if (!confirmUndo) {
    for (const row of snapshot.companies.updated) {
      const current = await prisma.fuelCompany.findUnique({ where: { id: row.id } });
      if (current && current.name !== row.after) throw new OfficeError("A company name changed after this action. Confirm undo to restore the earlier names anyway.");
    }
    for (const row of snapshot.trucks as { id: string; before: Record<string, string | null>; after?: Record<string, string | null> }[]) {
      if (!row.after) continue;
      const current = await prisma.truck.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (current.ownerName !== row.after.ownerName || current.truckCompany !== row.after.truckCompany || current.ownerOther !== row.after.ownerOther || current.transporterName !== row.after.transporterName) {
        throw new OfficeError("A truck changed after this action. Confirm undo to restore the earlier names anyway.");
      }
    }
    for (const row of snapshot.fuel as { id: string; before: { truckOwner: string; truckCompany: string }; after?: { truckOwner: string; truckCompany: string } }[]) {
      if (!row.after) continue;
      const current = await prisma.fuelRecord.findUnique({ where: { id: row.id } });
      if (current && (current.truckOwner !== row.after.truckOwner || current.truckCompany !== row.after.truckCompany)) {
        throw new OfficeError("A fuel record changed after this action. Confirm undo to restore the earlier names anyway.");
      }
    }
  }
  await prisma.$transaction(async (tx) => {
    for (const row of snapshot.companies.updated) {
      const current = await tx.fuelCompany.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (current.name !== row.after && !confirmUndo) continue;
      await tx.fuelCompany.update({ where: { id: row.id }, data: { name: row.before } });
    }
    for (const row of snapshot.companies.deleted) {
      const existing = await tx.fuelCompany.findUnique({ where: { id: row.id } });
      if (existing) continue;
      const nameTaken = await tx.fuelCompany.findUnique({ where: { name: row.name } });
      if (nameTaken) throw new OfficeError(`Cannot restore ${row.name} because that company name is already in use.`);
      await tx.fuelCompany.create({ data: { id: row.id, name: row.name } });
    }
    for (const row of snapshot.trucks as { id: string; before: Record<string, string | null>; after?: Record<string, string | null> }[]) {
      const current = await tx.truck.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (row.after && !confirmUndo && (current.ownerName !== row.after.ownerName || current.truckCompany !== row.after.truckCompany)) continue;
      await tx.truck.update({ where: { id: row.id }, data: row.before });
    }
    for (const row of snapshot.fuel as { id: string; before: { truckOwner: string; truckCompany: string }; after?: { truckOwner: string; truckCompany: string } }[]) {
      const current = await tx.fuelRecord.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (row.after && !confirmUndo && (current.truckOwner !== row.after.truckOwner || current.truckCompany !== row.after.truckCompany)) continue;
      await tx.fuelRecord.update({ where: { id: row.id }, data: row.before });
    }
    for (const row of snapshot.fieldLoads as { id: string; before: string; after?: string }[]) {
      const current = await tx.fieldLoadingTruck.findUnique({ where: { id: row.id } });
      if (!current) continue;
      if (row.after && !confirmUndo && current.ownerName !== row.after) continue;
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: row.before } });
    }
    for (const row of snapshot.loadings) await tx.fieldLoading.update({ where: { id: row.id }, data: { transportCompany: row.before } });
    for (const row of snapshot.gateChanges) await tx.fieldGateTruckChange.update({ where: { id: row.id }, data: { requestedOwnerName: row.before } });
    for (const row of snapshot.deleteRequests) await tx.tripDeleteRequest.update({ where: { id: row.id }, data: { truckOwner: row.before } });
    for (const row of snapshot.trips) await tx.trip.update({ where: { id: row.id }, data: { outsideTransporter: row.before } });
    for (const row of snapshot.truckChanges) await tx.tripTruckChange.update({ where: { id: row.id }, data: row.before });
    for (const row of snapshot.discounts) await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: row.before });
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: "UPDATE",
        entity: "OwnerNameNormalize",
        entityId: audit.id,
        module: "TRANSPORT",
        summary: audit.entity === "OwnerNameAlign" ? "Undid similar-name alignment" : "Undid owner and company name conversion",
        before: audit.after ?? undefined,
        after: audit.before ?? undefined,
      },
    });
  }, { timeout: 60000, maxWait: 10000 });
  resetFuelCompaniesMemo();
  return { undone: true };
}

export async function recentOwnerNameCleanups() {
  return prisma.auditLog.findMany({
    where: { OR: [{ entity: "OwnerNameNormalize", summary: { startsWith: "Converted owner" } }, { entity: "OwnerNameAlign", summary: { startsWith: "Aligned " } }] },
    orderBy: { at: "desc" },
    take: 4,
    select: { id: true, summary: true, at: true },
  });
}
