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
import { resetFuelCompaniesMemo } from "@/server/fuel-store";
import { OfficeError } from "@/server/office-store";

function assertAdmin(actor: Principal) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only Admin can review trucks that need cleanup.", 403);
}

function text(input: Record<string, string>, key: string): string {
  return String(input[key] ?? "").trim();
}

export async function listTruckCleanup(): Promise<CleanupItem[]> {
  const [trucks, fieldLoads] = await Promise.all([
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
      select: { id: true, plate: true, ownerName: true },
    }),
  ]);
  return detectTruckCleanup(trucks, fieldLoads);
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

  await prisma.$transaction(async (tx) => {
    for (const { truck, patch } of patches) {
      await tx.truck.update({ where: { id: truck.id }, data: patch });
      const details = truckFuelDetails({ ...truck, ...patch });
      if (details) {
        await tx.fuelRecord.updateMany({
          where: { truckId: truck.id },
          data: { truckOwner: details.owner, truckCompany: details.company },
        });
        await tx.fieldLoadingTruck.updateMany({
          where: { truckId: truck.id },
          data: { ownerName: truckOwnerName({ ...truck, ...patch }) },
        });
      }
    }

    const fuelRows = await tx.fuelRecord.findMany({ select: { id: true, truckOwner: true, truckCompany: true } });
    for (const row of fuelRows) {
      const data: { truckOwner?: string; truckCompany?: string } = {};
      if (namesMatch(row.truckOwner, fromName)) data.truckOwner = targets.ownerName;
      if (namesMatch(row.truckCompany, fromName)) data.truckCompany = targets.companyName;
      if (data.truckOwner || data.truckCompany) await tx.fuelRecord.update({ where: { id: row.id }, data });
    }

    const fieldRows = await tx.fieldLoadingTruck.findMany({ select: { id: true, ownerName: true } });
    for (const row of fieldRows) {
      if (namesMatch(row.ownerName, fromName)) {
        await tx.fieldLoadingTruck.update({ where: { id: row.id }, data: { ownerName: targets.companyName || targets.ownerName } });
      }
    }

    const loadings = await tx.fieldLoading.findMany({ select: { id: true, transportCompany: true } });
    for (const row of loadings) {
      if (namesMatch(row.transportCompany, fromName)) {
        await tx.fieldLoading.update({ where: { id: row.id }, data: { transportCompany: targets.companyName } });
      }
    }

    const gateChanges = await tx.fieldGateTruckChange.findMany({ select: { id: true, requestedOwnerName: true } });
    for (const row of gateChanges) {
      if (namesMatch(row.requestedOwnerName, fromName)) {
        await tx.fieldGateTruckChange.update({ where: { id: row.id }, data: { requestedOwnerName: targets.ownerName } });
      }
    }

    const deleteRequests = await tx.tripDeleteRequest.findMany({ select: { id: true, truckOwner: true } });
    for (const row of deleteRequests) {
      if (namesMatch(row.truckOwner, fromName)) {
        await tx.tripDeleteRequest.update({ where: { id: row.id }, data: { truckOwner: targets.ownerName } });
      }
    }

    const trips = await tx.trip.findMany({ select: { id: true, outsideTransporter: true } });
    for (const row of trips) {
      if (namesMatch(row.outsideTransporter, fromName)) {
        await tx.trip.update({ where: { id: row.id }, data: { outsideTransporter: targets.companyName || targets.ownerName } });
      }
    }

    const truckChanges = await tx.tripTruckChange.findMany({
      select: { id: true, currentOwner: true, proposedOwner: true, proposedCompany: true },
    });
    for (const row of truckChanges) {
      const data: { currentOwner?: string; proposedOwner?: string; proposedCompany?: string } = {};
      if (namesMatch(row.currentOwner, fromName)) data.currentOwner = targets.ownerName;
      if (namesMatch(row.proposedOwner, fromName)) data.proposedOwner = targets.ownerName;
      if (namesMatch(row.proposedCompany, fromName)) data.proposedCompany = targets.companyName;
      if (data.currentOwner || data.proposedOwner || data.proposedCompany) {
        await tx.tripTruckChange.update({ where: { id: row.id }, data });
      }
    }

    const discounts = await tx.fuelCompanyDiscount.findMany({ select: { id: true, companyName: true } });
    for (const row of discounts) {
      if (namesMatch(row.companyName, fromName)) {
        await tx.fuelCompanyDiscount.update({ where: { id: row.id }, data: { companyName: targets.companyName } });
      }
    }

    for (const name of [targets.companyName, targets.ownerName]) {
      if (!name) continue;
      await tx.fuelCompany.upsert({ where: { name }, update: {}, create: { name } });
    }

    const remaining = await tx.truck.findMany({
      select: { ownerName: true, ownerOther: true, transporterName: true, truckCompany: true },
    });
    const storedCompanies = await tx.fuelCompany.findMany({ select: { id: true, name: true } });
    for (const company of storedCompanies) {
      if (namesMatch(company.name, fromName) && !stillUsesName(fromName, remaining) && !namesMatch(company.name, targets.companyName) && !namesMatch(company.name, targets.ownerName)) {
        await tx.fuelCompany.delete({ where: { id: company.id } });
      }
    }
  });

  resetFuelCompaniesMemo();
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Truck",
    entityId: patches[0]?.truck.id || null,
    module: "TRANSPORT",
    summary: `Renamed owner/company ${fromName} to ${targets.ownerName === targets.companyName ? targets.ownerName : `${targets.ownerName} / ${targets.companyName}`} on ${patches.length} truck${patches.length === 1 ? "" : "s"}`,
    before: { name: fromName, trucks: patches.length },
    after: { ownerName: targets.ownerName, companyName: targets.companyName, combinedWith: combineWith },
  });

  return { trucks: patches.length, ownerName: targets.ownerName, companyName: targets.companyName, combinedWith: combineWith };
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
