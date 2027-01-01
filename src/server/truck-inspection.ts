import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import { appUrl, ownerAlertEmails, sendMail } from "@/lib/mail";
import { canSeeTruckInspection, isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  TRUCK_INSPECTION_ITEMS,
  inspectionDamageMessage,
  inspectionListMatchesQuery,
  inspectionOdometerIssue,
  inspectionOdometerJumpWarn,
  inspectionStatusOk,
  inspectionTyrePosition,
} from "@/lib/truck-inspection";
import { normalizeTyreSerial, tyreConditionOk, tyreInspectionMismatch, tyreMismatchAlert } from "@/lib/tyres";
import { OfficeError } from "@/server/office-store";
import { currentTyreLookups, currentTyresForTruck } from "@/server/tyres";

const PHOTO_LIMIT = 2_000_000;

function text(value: FormDataEntryValue | string | null | undefined): string {
  return String(value || "").trim();
}

async function lastOdometer(truckId: string): Promise<number | null> {
  const [job, inspection] = await Promise.all([
    prisma.spareJobCard.findFirst({ where: { truckId, deletedAt: null }, orderBy: { openedAt: "desc" }, select: { odometerKm: true } }),
    prisma.truckInspection.findFirst({ where: { truckId, deletedAt: null }, orderBy: { inspectedAt: "desc" }, select: { odometerKm: true } }),
  ]);
  const values = [job?.odometerKm, inspection?.odometerKm].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

export async function inspectionLookups() {
  const [trucks, drivers] = await Promise.all([
    prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true }, orderBy: { registration: "asc" }, take: 400 }),
    prisma.driver.findMany({ where: { active: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 300 }),
  ]);
  const tyresByTruck = await currentTyreLookups();
  const { lastDriversByTruck } = await import("@/server/last-drivers");
  const lastDrivers = await lastDriversByTruck(trucks.map((truck) => truck.id));
  return {
    trucks: trucks.map((truck) => ({ ...truck, lastDriverName: lastDrivers[truck.id]?.lastDriverName || "", lastDriverPhone: lastDrivers[truck.id]?.lastDriverPhone || "" })),
    drivers,
    tyresByTruck,
  };
}

export async function saveTruckInspection(user: Principal, form: FormData) {
  if (!canSeeTruckInspection(user)) throw new OfficeError("Inspection is not on your account", 403);
  const truck = await prisma.truck.findUnique({ where: { id: text(form.get("truckId")) } });
  if (!truck) throw new OfficeError("Choose a truck");
  const driverName = text(form.get("driverName"));
  const driverPhone = text(form.get("driverPhone"));
  if (!driverName) throw new OfficeError("Enter the driver name");
  const odometerKm = Math.round(Number(text(form.get("odometerKm"))) || 0);
  const lastKm = await lastOdometer(truck.id);
  const odoIssue = inspectionOdometerIssue(odometerKm, lastKm);
  if (odoIssue) throw new OfficeError(odoIssue);
  const signature = text(form.get("signatureData"));
  const match = signature.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new OfficeError("Capture the driver signature on the phone");

  const fitted = await currentTyresForTruck(truck.id);
  const items: {
    itemKey: string;
    label: string;
    status: string;
    note: string;
    photoBytes: Buffer | null;
    photoMime: string | null;
    expectedSerial: string;
    expectedCondition: string;
    serialSeen: string;
    conditionSeen: string;
    serialMatches: boolean;
    mismatchMessage: string;
  }[] = [];
  for (const item of TRUCK_INSPECTION_ITEMS) {
    let status = text(form.get(`status-${item.key}`)).toUpperCase();
    const note = text(form.get(`note-${item.key}`));
    const photo = form.get(`photo-${item.key}`);
    let photoBytes: Buffer | null = null;
    let photoMime: string | null = null;
    if (photo instanceof File && photo.size > 0) {
      if (photo.size > PHOTO_LIMIT) throw new OfficeError("Photo must be under 2 MB");
      photoBytes = Buffer.from(await photo.arrayBuffer());
      photoMime = photo.type || "image/jpeg";
    }
    const position = inspectionTyrePosition(item.key);
    const expected = position ? fitted.find((row) => row.position === position) : null;
    const serialMatches = text(form.get(`serialMatch-${item.key}`)) === "1";
    const serialSeen = serialMatches && expected ? expected.serial : normalizeTyreSerial(text(form.get(`serialSeen-${item.key}`)));
    const conditionSeen = (text(form.get(`conditionSeen-${item.key}`)) || (serialMatches && expected ? expected.condition : "")).toUpperCase();
    let mismatchMessage = "";
    if (expected) {
      if (!serialMatches && !serialSeen) throw new OfficeError(`Confirm the serial on ${item.label}, or type the serial seen`);
      if (!serialMatches && !tyreConditionOk(conditionSeen)) throw new OfficeError(`Enter NEW or RE-TREAD for the tyre seen on ${item.label}`);
      if (tyreInspectionMismatch({
        expectedSerial: expected.serial,
        expectedCondition: expected.condition,
        serialMatches,
        serialSeen,
        conditionSeen: conditionSeen || expected.condition,
      })) {
        status = "DAMAGED";
        mismatchMessage = tyreMismatchAlert({
          plate: truck.registration,
          position: position || "",
          fittedCondition: expected.condition,
          fittedSerial: expected.serial,
          foundSerial: serialSeen || "unknown",
          foundCondition: conditionSeen || "unknown",
        });
      }
    }
    if (!inspectionStatusOk(status)) throw new OfficeError(`Mark ${item.label} GOOD, FAIR, or DAMAGED`);
    if (status === "DAMAGED" && !photoBytes) throw new OfficeError(`Add a photo for ${item.label}`);
    items.push({
      itemKey: item.key,
      label: item.label,
      status,
      note: mismatchMessage ? `${mismatchMessage}${note ? ` · ${note}` : ""}` : note,
      photoBytes,
      photoMime,
      expectedSerial: expected?.serial || "",
      expectedCondition: expected?.condition || "",
      serialSeen,
      conditionSeen,
      serialMatches,
      mismatchMessage,
    });
  }

  const inspection = await prisma.truckInspection.create({
    data: {
      truckId: truck.id,
      plate: truck.registration,
      driverName,
      driverPhone,
      odometerKm,
      odometerWarn: inspectionOdometerJumpWarn(odometerKm, lastKm),
      inspectedById: user.id,
      hasDamage: items.some((item) => item.status === "DAMAGED"),
      signatureMime: match[1],
      signatureBytes: Uint8Array.from(Buffer.from(match[2], "base64")),
      items: {
        create: items.map((item) => ({
          itemKey: item.itemKey,
          label: item.label,
          status: item.status,
          note: item.note,
          photoMime: item.photoMime,
          photoBytes: item.photoBytes ? Uint8Array.from(item.photoBytes) : null,
          expectedSerial: item.expectedSerial,
          expectedCondition: item.expectedCondition,
          serialSeen: item.serialSeen,
          conditionSeen: item.conditionSeen,
          serialMatches: item.serialMatches,
        })),
      },
    },
    include: { items: true },
  });

  const damaged = inspection.items.filter((item) => item.status === "DAMAGED");
  for (const item of damaged) {
    const saved = items.find((row) => row.itemKey === item.itemKey);
    const message = saved?.mismatchMessage || inspectionDamageMessage(inspection.plate, item.label);
    await prisma.truckInspectionAlert.create({
      data: { inspectionId: inspection.id, itemId: item.id, message },
    });
    await prisma.officeAlert.create({
      data: { module: "INSPECTION", kind: "TRUCK_DAMAGE", message: `${message}. /inspection/${inspection.id}`, status: "OPEN" },
    });
  }
  if (damaged.length) {
    const to = ownerAlertEmails().join(", ");
    if (to) {
      const lines = damaged.map((item) => items.find((row) => row.itemKey === item.itemKey)?.mismatchMessage || inspectionDamageMessage(inspection.plate, item.label)).join("\n");
      await sendMail({
        to,
        subject: `${inspection.plate} inspection damage`,
        text: `${lines}\n${appUrl()}/inspection/${inspection.id}`,
        html: `<p>${lines.replace(/\n/g, "<br>")}</p><p><a href="${appUrl()}/inspection/${inspection.id}">Open inspection</a></p>`,
        kind: "inspection_damage",
      });
    }
  }
  const { readTyreFitForm, tyreFitAnswerIssue, tyreIssueDraftIssue } = await import("@/lib/tyres");
  const answer = readTyreFitForm(form);
  const answerIssue = tyreFitAnswerIssue(answer.fitted, answer.count);
  if (answerIssue) throw new OfficeError(answerIssue);
  if (answer.fitted === "YES") {
    const draftIssue = tyreIssueDraftIssue(answer.drafts);
    if (draftIssue) throw new OfficeError(draftIssue);
    const { applyTyreFitmentDrafts } = await import("@/server/tyres");
    await applyTyreFitmentDrafts(user, { truckId: truck.id, plate: truck.registration, odometerKm, drafts: answer.drafts });
  }
  await writeAudit({ userId: user.id, action: "CREATE", entity: "TruckInspection", entityId: inspection.id, summary: `Inspected ${inspection.plate}` });
  return inspection;
}

export async function listTruckInspections(user: Principal, filter: { truckId?: string; day?: string; damage?: boolean; q?: string }) {
  if (!canSeeTruckInspection(user)) throw new OfficeError("Inspection is not on your account", 403);
  const dayStart = filter.day ? new Date(`${filter.day}T00:00:00+03:00`) : null;
  const dayEnd = dayStart ? new Date(dayStart.getTime() + 24 * 60 * 60 * 1000) : null;
  const rows = await prisma.truckInspection.findMany({
    where: {
      deletedAt: null,
      ...(filter.truckId ? { truckId: filter.truckId } : {}),
      ...(filter.damage ? { hasDamage: true } : {}),
      ...(dayStart && dayEnd ? { inspectedAt: { gte: dayStart, lt: dayEnd } } : {}),
    },
    orderBy: { inspectedAt: "desc" },
    take: 120,
    select: {
      id: true,
      plate: true,
      truckId: true,
      driverName: true,
      inspectedAt: true,
      hasDamage: true,
      odometerKm: true,
      inspectedById: true,
      items: { select: { label: true, note: true, status: true } },
    },
  });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.inspectedById))] } }, select: { id: true, name: true } });
  return rows
    .map((row) => ({ ...row, inspectedByName: users.find((person) => person.id === row.inspectedById)?.name || "Unknown" }))
    .filter((row) => inspectionListMatchesQuery(row, filter.q || ""))
    .slice(0, 80);
}

export async function truckInspectionDetail(user: Principal, id: string) {
  if (!canSeeTruckInspection(user)) throw new OfficeError("Inspection is not on your account", 403);
  const row = await prisma.truckInspection.findUnique({
    where: { id },
    include: {
      items: { select: { id: true, itemKey: true, label: true, status: true, note: true, photoMime: true, expectedSerial: true, expectedCondition: true, serialSeen: true, conditionSeen: true, serialMatches: true } },
      alerts: true,
      changeRequests: { where: { status: "PENDING" } },
    },
  });
  if (!row || row.deletedAt) throw new OfficeError("Inspection not found", 404);
  const inspector = await prisma.user.findUnique({ where: { id: row.inspectedById }, select: { name: true } });
  return { ...row, inspectedByName: inspector?.name || "Unknown", pendingChange: row.changeRequests[0] || null };
}

export async function truckInspectionHistory(user: Principal, truckId: string) {
  return listTruckInspections(user, { truckId });
}

export async function inspectionItemPhoto(user: Principal, itemId: string) {
  if (!canSeeTruckInspection(user)) throw new OfficeError("Not allowed", 403);
  const item = await prisma.truckInspectionItem.findUnique({ where: { id: itemId } });
  if (!item?.photoBytes) throw new OfficeError("Photo not found", 404);
  return item;
}

export async function markInspectionAlertAction(user: Principal, alertId: string, note: string) {
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can mark action taken", 403);
  const alert = await prisma.truckInspectionAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.status !== "OPEN") throw new OfficeError("That alert is no longer open");
  if (!text(note)) throw new OfficeError("Enter the action taken");
  await prisma.truckInspectionAlert.update({
    where: { id: alert.id },
    data: { status: "ACTION_TAKEN", actionNote: text(note), actionById: user.id, actionAt: new Date() },
  });
  await prisma.officeAlert.updateMany({
    where: { module: "INSPECTION", kind: "TRUCK_DAMAGE", status: "OPEN", message: { startsWith: alert.message } },
    data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: user.id },
  });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "TruckInspectionAlert", entityId: alert.id, summary: `Action taken: ${alert.message}` });
}

export async function listInspectionAlerts(user: Principal) {
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can see inspection alerts", 403);
  return prisma.truckInspectionAlert.findMany({
    orderBy: { createdAt: "desc" },
    take: 80,
    include: { inspection: { select: { id: true, plate: true } } },
  });
}

export async function requestInspectionChange(user: Principal, inspectionId: string, kind: "EDIT" | "DELETE", reason: string) {
  if (!canSeeTruckInspection(user)) throw new OfficeError("Inspection is not on your account", 403);
  const row = await prisma.truckInspection.findUnique({ where: { id: inspectionId }, include: { changeRequests: { where: { status: "PENDING" } } } });
  if (!row || row.deletedAt) throw new OfficeError("Inspection not found", 404);
  if (!text(reason)) throw new OfficeError("Enter a reason");
  if (row.changeRequests.length) throw new OfficeError("A change is already waiting for Super Admin");
  await prisma.truckInspectionChangeRequest.create({
    data: { inspectionId, kind, reason: text(reason), requestedById: user.id },
  });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "TruckInspection", entityId: inspectionId, summary: `${kind} requested for ${row.plate}: ${text(reason)}` });
}

export async function decideInspectionChange(user: Principal, requestId: string, decision: "approve" | "reject") {
  if (!isSuperAdmin(user)) throw new OfficeError("Only Super Admin can approve an inspection change", 403);
  const row = await prisma.truckInspectionChangeRequest.findUnique({ where: { id: requestId } });
  if (!row || row.status !== "PENDING") throw new OfficeError("That change is no longer waiting");
  await prisma.truckInspectionChangeRequest.update({
    where: { id: row.id },
    data: { status: decision === "approve" ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date() },
  });
  if (decision === "approve" && row.kind === "DELETE") {
    await prisma.truckInspection.update({ where: { id: row.inspectionId }, data: { deletedAt: new Date(), deletedById: user.id } });
  }
  await writeAudit({ userId: user.id, action: decision === "approve" ? "APPROVE" : "REJECT", entity: "TruckInspection", entityId: row.inspectionId, summary: `${decision} inspection ${row.kind.toLowerCase()}` });
}

export async function listPendingInspectionChanges(user: Principal) {
  if (!isSuperAdmin(user) && !isAdmin(user)) return [];
  return prisma.truckInspectionChangeRequest.findMany({
    where: { status: "PENDING" },
    include: { inspection: { select: { plate: true, inspectedAt: true } } },
    orderBy: { requestedAt: "asc" },
  });
}
