import { canApproveSpares, canSeeSpares, canSeeTruckInspection, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  normalizeTyreSerial,
  spareNeedsTyreSerial,
  tyreIssueDraftIssue,
  tyrePositionLabel,
  tyreSerialConflictMessage,
  type TyreIssueDraft,
} from "@/lib/tyres";
import { OfficeError } from "@/server/office-store";

export async function findActiveTyreBySerial(serial: string) {
  const key = normalizeTyreSerial(serial);
  if (!key) return null;
  return prisma.tyreFitment.findFirst({
    where: { serial: key, removedAt: null },
    orderBy: { fittedAt: "desc" },
  });
}

export async function currentTyresForTruck(truckId: string) {
  return prisma.tyreFitment.findMany({
    where: { truckId, removedAt: null },
    orderBy: { position: "asc" },
  });
}

export async function currentTyreLookups() {
  const rows = await prisma.tyreFitment.findMany({
    where: { removedAt: null, truckId: { not: null } },
    select: { truckId: true, position: true, serial: true, condition: true },
  });
  const byTruck: Record<string, { position: string; serial: string; condition: string }[]> = {};
  for (const row of rows) {
    if (!row.truckId) continue;
    byTruck[row.truckId] = byTruck[row.truckId] || [];
    byTruck[row.truckId].push({ position: row.position, serial: row.serial, condition: row.condition });
  }
  return byTruck;
}

export async function tyreSerialHoldForDrafts(drafts: TyreIssueDraft[], truckId: string | null, plate: string) {
  for (const draft of drafts) {
    const active = await findActiveTyreBySerial(draft.serial);
    if (!active) continue;
    const sameTruck = (truckId && active.truckId === truckId) || (!truckId && active.plate === plate);
    if (!sameTruck) {
      return { hold: true, warning: tyreSerialConflictMessage(draft.serial, active.plate) };
    }
  }
  return { hold: false, warning: "" };
}

export async function saveIssueLineTyres(lineId: string, drafts: TyreIssueDraft[]) {
  await prisma.spareIssueLineTyre.deleteMany({ where: { lineId } });
  if (!drafts.length) return;
  await prisma.spareIssueLineTyre.createMany({
    data: drafts.map((draft) => ({ lineId, serial: draft.serial, position: draft.position, condition: draft.condition, oldSerial: draft.oldSerial || "" })),
  });
}

export async function applyTyreFitmentDrafts(user: Principal, input: {
  truckId: string | null;
  plate: string;
  jobCardId?: string | null;
  odometerKm?: number | null;
  drafts: TyreIssueDraft[];
}) {
  for (const tyre of input.drafts) {
    if (tyre.oldSerial) {
      const old = await findActiveTyreBySerial(tyre.oldSerial);
      if (old) {
        await prisma.tyreFitment.update({
          where: { id: old.id },
          data: { removedAt: new Date(), removedReason: `Replaced by ${tyre.serial}`, removedById: user.id },
        });
      }
    }
    const current = await prisma.tyreFitment.findFirst({
      where: {
        removedAt: null,
        position: tyre.position,
        ...(input.truckId ? { truckId: input.truckId } : { plate: input.plate }),
      },
    });
    if (current && current.serial !== tyre.serial) {
      await prisma.tyreFitment.update({
        where: { id: current.id },
        data: { removedAt: new Date(), removedReason: tyre.oldSerial ? `Replaced by ${tyre.serial}` : "Position refitted", removedById: user.id },
      });
    }
    const already = await findActiveTyreBySerial(tyre.serial);
    if (already && ((input.truckId && already.truckId === input.truckId) || already.plate === input.plate) && already.position === tyre.position) {
      continue;
    }
    await prisma.tyreFitment.create({
      data: {
        truckId: input.truckId,
        plate: input.plate,
        position: tyre.position,
        serial: tyre.serial,
        condition: tyre.condition,
        odometerKm: input.odometerKm ?? null,
        jobCardId: input.jobCardId || null,
        fittedById: user.id,
      },
    });
  }
}

export async function applyApprovedTyreFitments(user: Principal, issue: {
  id: string;
  truckId: string | null;
  plate: string;
  jobCardId: string | null;
  kind: string;
  lines: {
    id: string;
    part: { code: string; category: string; partType: string; name: string };
    tyres: { serial: string; position: string; condition: string; oldSerial?: string | null }[];
    oldTyreSerial: string | null;
  }[];
}) {
  if (issue.kind === "RETURN") return;
  const job = issue.jobCardId ? await prisma.spareJobCard.findUnique({ where: { id: issue.jobCardId }, select: { odometerKm: true } }) : null;
  for (const line of issue.lines) {
    if (!spareNeedsTyreSerial(line.part)) continue;
    if (line.oldTyreSerial) {
      const old = await findActiveTyreBySerial(line.oldTyreSerial);
      if (old) {
        await prisma.tyreFitment.update({
          where: { id: old.id },
          data: { removedAt: new Date(), removedReason: "Replaced, old tyre returned", removedById: user.id },
        });
      }
    }
    await applyTyreFitmentDrafts(user, {
      truckId: issue.truckId,
      plate: issue.plate,
      jobCardId: issue.jobCardId,
      odometerKm: job?.odometerKm ?? null,
      drafts: line.tyres.map((tyre) => ({
        serial: tyre.serial,
        position: tyre.position,
        condition: tyre.condition,
        oldSerial: tyre.oldSerial || line.oldTyreSerial || "",
      })),
    });
    if (line.tyres.length) {
      await prisma.tyreFitment.updateMany({
        where: { serial: { in: line.tyres.map((tyre) => tyre.serial) }, removedAt: null, issueId: null },
        data: { issueId: issue.id, issueLineId: line.id },
      });
    }
  }
}

export async function truckTyrePage(user: Principal, truckId: string) {
  if (!canSeeSpares(user) && !canSeeTruckInspection(user)) throw new OfficeError("Tyres are not on your account", 403);
  const truck = await prisma.truck.findUnique({ where: { id: truckId }, select: { id: true, registration: true, ownerName: true, truckCompany: true, transporterName: true } });
  if (!truck) throw new OfficeError("Truck not found", 404);
  const [current, history] = await Promise.all([
    prisma.tyreFitment.findMany({ where: { truckId, removedAt: null }, orderBy: { position: "asc" } }),
    prisma.tyreFitment.findMany({ where: { truckId }, orderBy: { fittedAt: "desc" }, take: 80 }),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(history.map((row) => row.fittedById))] } },
    select: { id: true, name: true },
  });
  return {
    truck: {
      id: truck.id,
      registration: truck.registration,
      ownerName: truck.ownerName || truck.truckCompany || truck.transporterName || "",
    },
    current: current.map((row) => ({ ...row, positionLabel: tyrePositionLabel(row.position) })),
    history: history.map((row) => ({
      ...row,
      positionLabel: tyrePositionLabel(row.position),
      fittedByName: users.find((person) => person.id === row.fittedById)?.name || "Unknown",
    })),
  };
}

export async function searchTyreSerial(user: Principal, serialInput: string) {
  if (!canSeeSpares(user) && !canSeeTruckInspection(user)) throw new OfficeError("Tyres are not on your account", 403);
  const serial = normalizeTyreSerial(serialInput);
  if (!serial) return [];
  const rows = await prisma.tyreFitment.findMany({
    where: { serial },
    orderBy: { fittedAt: "desc" },
    take: 40,
  });
  return rows.map((row) => ({ ...row, positionLabel: tyrePositionLabel(row.position) }));
}

export async function listTyreTrucks(user: Principal) {
  if (!canSeeSpares(user) && !canSeeTruckInspection(user)) throw new OfficeError("Tyres are not on your account", 403);
  return prisma.truck.findMany({
    select: { id: true, registration: true, ownerName: true, truckCompany: true, transporterName: true },
    orderBy: { registration: "asc" },
    take: 400,
  }).then((trucks) => trucks.map((truck) => ({
    id: truck.id,
    registration: truck.registration,
    ownerName: truck.ownerName || truck.truckCompany || truck.transporterName || "",
  })));
}

export function assertTyreDrafts(part: { code: string; category: string; partType: string; name: string }, qty: number, drafts: TyreIssueDraft[]) {
  if (!spareNeedsTyreSerial(part)) return;
  const issue = tyreIssueDraftIssue(drafts);
  if (issue) throw new OfficeError(issue);
  if (drafts.length !== qty) throw new OfficeError("Enter a serial, position, and condition for each tyre");
}

export function canApproveTyreSerialHold(user: Principal) {
  return canApproveSpares(user);
}
