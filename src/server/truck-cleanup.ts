import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import { isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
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
