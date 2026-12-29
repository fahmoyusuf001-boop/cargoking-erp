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
import { fleetClass, registeredTruckIdentity } from "@/lib/truck-owner-lock";
import { linkedNameDecision } from "@/lib/owner-rename";
import { resetFuelCompaniesMemo } from "@/server/fuel-store";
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
  groups: OwnerCompanyGroup[];
  existingNames: string[];
  companies: { id: string; name: string }[];
}> {
  const [trucks, fieldLoads, fuelRecords, companies] = await Promise.all([
    prisma.truck.findMany({ select: truckNameSelect, orderBy: { registration: "asc" } }),
    prisma.fieldLoadingTruck.findMany({ where: { NOT: { plate: "" } }, select: { ownerName: true } }),
    prisma.fuelRecord.findMany({ select: { truckOwner: true, truckCompany: true } }),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
  ]);
  const extraNames = [
    ...fieldLoads.map((row) => ({ name: row.ownerName, records: 1 })),
    ...fuelRecords.flatMap((row) => [
      { name: row.truckOwner, records: 1 },
      { name: row.truckCompany, records: 1 },
    ]),
  ];
  return {
    groups: groupFlaggedOwnerCompanies(trucks, extraNames),
    existingNames: collectExistingOwnerCompanyNames(trucks, companies),
    companies,
  };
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
  const conflictChoice = text(input, "conflictChoice");
  if (conflicts.length && conflictChoice !== "leave" && conflictChoice !== "align") {
    throw new OfficeError(`${conflicts.length} linked record${conflicts.length === 1 ? "" : "s"} name a different owner or company. Choose whether to leave those records or align them to the truck.`);
  }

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
      await tx.fuelRecord.update({ where: { id: row.id }, data: { truckOwner: nextOwner, truckCompany: nextCompany } });
      snapshot.fuel.push({ id: row.id, before: { truckOwner: row.truckOwner, truckCompany: row.truckCompany }, after: { truckOwner: nextOwner, truckCompany: nextCompany } });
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
      await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: next } });
      snapshot.fieldLoads.push({ id: row.id, before: row.ownerName, after: next });
    }

    await renameMatchingText(tx, fromName, targets);

    for (const name of [targets.companyName, targets.ownerName]) {
      if (!name) continue;
      const existing = await tx.fuelCompany.findUnique({ where: { name } });
      if (!existing) {
        await tx.fuelCompany.create({ data: { name } });
        snapshot.companies.created.push(name);
      }
    }
    const surviving = await tx.fuelCompany.findUnique({ where: { name: targets.companyName } });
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
        const after = { companyName: targets.companyName, companyId: surviving?.id || row.companyId };
        await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: after });
        snapshot.discounts.push({ id: row.id, before: { companyName: row.companyName, companyId: row.companyId }, after });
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
        after: { ownerName: targets.ownerName, companyName: targets.companyName, combinedWith: combineWith, conflictChoice: conflictChoice || null, discountKeep: text(input, "discountKeep") || null },
      },
    });
    auditId = audit.id;
  }, { timeout: 60000, maxWait: 10000 });

  resetFuelCompaniesMemo();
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
  const ownerName = text(input, "ownerName") || text(input, "truckCompany");
  const truckCompany = text(input, "truckCompany") || ownerName;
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
  const plate = normalizeTruckPlate(text(input, "registration") || text(input, "truckNumber") || truck.registration);
  if (!plate) throw new OfficeError("Truck Number is required");
  const clash = findTruckByPlate(
    await prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true, ownerCompany: true, ownerOther: true, transporterName: true, truckCompany: true } }),
    plate,
    truck.id,
  );
  if (clash) throw new OfficeError(duplicateTruckMessage(clash.registration, registeredTruckOwner(clash)));
  await prisma.fuelCompany.upsert({ where: { name: truckCompany }, update: {}, create: { name: truckCompany } });
  const saved = await prisma.truck.update({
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
  await writeAudit({ userId: actor.id, action: "UPDATE", entity: "Truck", entityId: truck.id, module: "TRANSPORT", summary: `Cleanup edit for truck ${saved.registration}` });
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
