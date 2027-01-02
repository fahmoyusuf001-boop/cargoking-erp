import { isSuperAdmin } from "@/lib/account-guards";
import { writeAudit } from "@/lib/audit";
import type { Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

export async function requestRecordDeletion(actor: Principal, entity: string, entityId: string, label: string, reason: string) {
  if (!reason.trim()) throw new OfficeError("A reason is required");
  const waiting = await prisma.recordDeleteRequest.findFirst({ where: { entity, entityId, status: "PENDING" } });
  if (waiting) throw new OfficeError("A delete request is already waiting");
  await prisma.recordDeleteRequest.create({
    data: { entity, entityId, label, reason: reason.trim(), requestedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity,
    entityId,
    module: "ADMIN",
    summary: `Delete requested for ${entity} ${label}. By ${actor.name}. Reason: ${reason.trim()}`,
  });
}

export async function listRecordDeleteRequests() {
  const rows = await prisma.recordDeleteRequest.findMany({ where: { status: "PENDING" }, orderBy: { requestedAt: "asc" } });
  const names = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((user) => [user.id, user.name]));
  return rows.map((row) => ({ ...row, requestedBy: names.get(row.requestedById) || "—" }));
}

export async function countRecordDeleteRequests() {
  return prisma.recordDeleteRequest.count({ where: { status: "PENDING" } });
}

async function applyRecordDeletion(entity: string, entityId: string) {
  if (entity === "Depot") {
    await prisma.depot.update({ where: { id: entityId }, data: { active: false } });
    return;
  }
  if (entity === "SmsRecipient") {
    await prisma.smsRecipient.update({ where: { id: entityId }, data: { active: false } });
    return;
  }
  throw new OfficeError("This delete request cannot be applied", 400);
}

export async function decideRecordDeletion(actor: Principal, requestId: string, decision: string, note: string) {
  if (!isSuperAdmin(actor)) throw new OfficeError("Only a Super Admin can decide a delete request", 403);
  const request = await prisma.recordDeleteRequest.findUnique({ where: { id: requestId } });
  if (!request || request.status !== "PENDING") throw new OfficeError("This delete request is not waiting", 404);
  if (decision === "approve") {
    await applyRecordDeletion(request.entity, request.entityId);
    await prisma.recordDeleteRequest.update({
      where: { id: request.id },
      data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), decideNote: note.trim() },
    });
    await writeAudit({
      userId: actor.id,
      action: "DELETE",
      entity: request.entity,
      entityId: request.entityId,
      module: "ADMIN",
      summary: `Approved delete of ${request.entity} ${request.label}. By ${actor.name}.`,
    });
    return;
  }
  if (!note.trim()) throw new OfficeError("A reason is required");
  await prisma.recordDeleteRequest.update({
    where: { id: request.id },
    data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decideNote: note.trim() },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: request.entity,
    entityId: request.entityId,
    module: "ADMIN",
    summary: `Rejected delete of ${request.entity} ${request.label}. By ${actor.name}. Reason: ${note.trim()}`,
  });
}
