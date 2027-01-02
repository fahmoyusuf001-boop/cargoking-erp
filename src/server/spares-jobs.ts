import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import {
  canApproveSpares,
  canCloseSpareJobCard,
  canOpenSpareJobCard,
  canSeeSpareCost,
  canHandOverSpareJobPart,
  canSeeSpareJobCardRequests,
  canSeeSpares,
  canWorkSpareJobCard,
  isAdmin,
  isSparesManager,
  type Principal,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { spareIsOutsideTruck, spareHasApprovedPrice, SPARE_NO_PRICE_YET } from "@/lib/spares";
import { spareNeedsTyreSerial } from "@/lib/tyres";
import {
  spareIsConsumablePart,
  spareJobCardNumber,
  spareJobCardOldPartLabel,
  spareJobCardRequestStatus,
  spareJobCurrentStep,
  spareJobEngineHoursIssue,
  spareJobFinishIssue,
  spareJobInspectionIssue,
  spareServiceFormIssue,
  spareServiceSince,
  spareLastServiceLine,
  spareRequireLastServiceMileage,
  spareJobOdometerIssue,
  spareJobOdometerJumpWarn,
  spareJobOpenFor,
  SPARE_JOB_OIL_CHANGE_WORK,
  SPARE_SERVICE_OVERDUE_MS,
  spareServiceOverdue,
  spareJobOverdue,
  spareJobSameOpenerCloser,
  spareJobWaitingForAli,
  type SpareJobListTab,
  spareOldPartReady,
  sparePartsPerTenThousandKm,
  spareSignatureDone,
  SPARE_JOB_SIGNATURES,
  type SpareJobSignatureRole,
} from "@/lib/spares-jobs";
import { nairobiToday } from "@/lib/dates";
import { OfficeError } from "@/server/office-store";
import { ensureSparesStore } from "@/server/spares";

const PHOTO_LIMIT = 2_000_000;

async function audit(user: Principal, action: string, entityId: string, summary: string) {
  await writeAudit({ userId: user.id, action, entity: "SpareJobCard", entityId, summary, moneyRecord: true });
}

async function recordStep(user: Principal, jobCardId: string, action: string) {
  await prisma.spareJobStepEvent.create({ data: { jobCardId, userId: user.id, action } });
}

export async function findOpenJobCardForTruck(truckId: string) {
  return prisma.spareJobCard.findFirst({
    where: { truckId, status: "OPEN", deletedAt: null },
    select: { id: true, number: true, plate: true },
    orderBy: { openedAt: "desc" },
  });
}

export async function setJobCardClerk(actor: Principal, userId: string, enabled: boolean) {
  if (!isAdmin(actor) && !isSuperAdmin(actor)) throw new OfficeError("Only an admin can change the Job card clerk flag", 403);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new OfficeError("User not found", 404);
  if (target.jobCardClerk === enabled) return;
  await prisma.user.update({ where: { id: userId }, data: { jobCardClerk: enabled } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    summary: `${enabled ? "Made" : "Removed"} Job card clerk for ${target.email}`,
    before: { jobCardClerk: target.jobCardClerk },
    after: { jobCardClerk: enabled },
  });
}

function text(value: FormDataEntryValue | string | null | undefined): string {
  return String(value || "").trim();
}

async function rememberPerson(kind: string, name: string, phone: string) {
  if (!name) return;
  await prisma.spareJobPerson.upsert({
    where: { kind_name_phone: { kind, name, phone } },
    update: {},
    create: { kind, name, phone },
  });
}

async function nextJobNumber(year: number): Promise<{ seq: number; number: string }> {
  const row = await prisma.spareJobCardSeq.upsert({
    where: { year },
    update: { last: { increment: 1 } },
    create: { year, last: 1 },
  });
  return { seq: row.last, number: spareJobCardNumber(year, row.last) };
}

async function lastOdometer(truckId: string, exceptId?: string): Promise<number | null> {
  const row = await prisma.spareJobCard.findFirst({
    where: { truckId, deletedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: { openedAt: "desc" },
    select: { odometerKm: true },
  });
  return row ? row.odometerKm : null;
}

/** Highest km already recorded for this truck on job cards, inspections, or tyres. */
export async function lastTruckRecordedKm(truckId: string): Promise<number | null> {
  const [job, inspection, fit, check] = await Promise.all([
    prisma.spareJobCard.findMany({ where: { truckId, deletedAt: null }, select: { odometerKm: true, serviceOdometerKm: true } }),
    prisma.truckInspection.findFirst({ where: { truckId, deletedAt: null }, orderBy: { odometerKm: "desc" }, select: { odometerKm: true } }),
    prisma.tyreFitment.findFirst({ where: { truckId }, orderBy: { odometerKm: "desc" }, select: { odometerKm: true, removedOdometerKm: true } }),
    prisma.tyreCheck.findFirst({ where: { truckId }, orderBy: { odometerKm: "desc" }, select: { odometerKm: true } }),
  ]);
  const values = [
    ...job.flatMap((row) => [row.odometerKm, row.serviceOdometerKm]),
    inspection?.odometerKm,
    fit?.odometerKm,
    fit?.removedOdometerKm,
    check?.odometerKm,
  ].filter((value): value is number => value != null && value > 0);
  return values.length ? Math.max(...values) : null;
}

export async function lastTruckEngineHours(truckId: string): Promise<number | null> {
  const rows = await prisma.spareJobCard.findMany({
    where: { truckId, deletedAt: null, OR: [{ engineHours: { not: null } }, { serviceEngineHours: { not: null } }] },
    select: { engineHours: true, serviceEngineHours: true },
  });
  const values = rows.flatMap((row) => [row.engineHours, row.serviceEngineHours]).filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

export async function jobCardConfirmNames() {
  const [people, users] = await Promise.all([
    prisma.spareJobPerson.findMany({ select: { name: true }, orderBy: { name: "asc" }, take: 300 }),
    prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { name: true }, orderBy: { name: "asc" }, take: 300 }),
  ]);
  return [...new Set([...people.map((row) => row.name), ...users.map((row) => row.name)].map((name) => name.trim()).filter(Boolean))];
}

export async function lastFinishedService(truckId: string) {
  const [record, row] = await Promise.all([
    prisma.truckServiceRecord.findFirst({ where: { truckId }, orderBy: { recordedAt: "desc" } }),
    prisma.spareJobCard.findFirst({
      where: { truckId, deletedAt: null, status: "CLOSED", jobType: "SERVICE" },
      orderBy: { closedAt: "desc" },
      select: { closedAt: true, odometerKm: true, serviceOdometerKm: true },
    }),
  ]);
  if (record) {
    return { date: nairobiToday(record.lastServiceDate), odometerKm: record.lastServiceKm };
  }
  if (!row?.closedAt) return { date: "", odometerKm: null as number | null };
  return {
    date: nairobiToday(row.closedAt),
    odometerKm: row.serviceOdometerKm || row.odometerKm || null,
  };
}

export async function recordTruckService(input: {
  truckId: string;
  lastServiceDate: Date;
  lastServiceKm: number | null;
  sourceJobCardId: string;
  recordedById: string;
}) {
  await prisma.truckServiceRecord.create({
    data: {
      truckId: input.truckId,
      lastServiceDate: input.lastServiceDate,
      lastServiceKm: input.lastServiceKm,
      sourceJobCardId: input.sourceJobCardId,
      recordedById: input.recordedById,
    },
  });
}

export async function truckServiceSummary(truckId: string) {
  const record = await prisma.truckServiceRecord.findFirst({
    where: { truckId },
    orderBy: { recordedAt: "desc" },
  });
  if (!record) return null;
  const today = nairobiToday();
  const date = nairobiToday(record.lastServiceDate);
  const daysAgo = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000));
  const tripCount = await prisma.trip.count({ where: { truckId, deletedAt: null } });
  const tripsSince = tripCount > 0
    ? await prisma.trip.count({
      where: {
        truckId,
        deletedAt: null,
        OR: [
          { loadingDate: { gte: record.lastServiceDate } },
          { loadingDate: null, recordedAt: { gte: record.lastServiceDate } },
        ],
      },
    })
    : null;
  const latestKm = await lastTruckRecordedKm(truckId);
  const kmSince = record.lastServiceKm != null && latestKm != null && latestKm >= record.lastServiceKm
    ? latestKm - record.lastServiceKm
    : null;
  return {
    line: spareLastServiceLine({ date, daysAgo, km: record.lastServiceKm }),
    tripsSince,
    kmSince,
  };
}

export async function findOpenOilChangeCard(truckId: string, exceptId?: string) {
  return prisma.spareJobCard.findFirst({
    where: {
      truckId,
      status: "OPEN",
      deletedAt: null,
      jobType: "SERVICE",
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, number: true, status: true },
    orderBy: { openedAt: "desc" },
  });
}

export const SPARE_SERVICE_PENDING = "Service pending";

export async function openServicePendingTruckIds(): Promise<Set<string>> {
  const rows = await prisma.spareJobCard.findMany({
    where: { status: "OPEN", deletedAt: null, jobType: "SERVICE" },
    select: { truckId: true },
  });
  return new Set(rows.map((row) => row.truckId));
}

/** Raise one admin alert per Oil Change card that is still open after 24 hours. */
export async function raiseOverdueServiceAlerts(now = new Date()) {
  const cutoff = new Date(now.getTime() - SPARE_SERVICE_OVERDUE_MS);
  const cards = await prisma.spareJobCard.findMany({
    where: { status: "OPEN", deletedAt: null, jobType: "SERVICE", openedAt: { lte: cutoff } },
    select: { id: true, number: true, plate: true, truckId: true, driverName: true, odometerKm: true, openedById: true },
    take: 40,
  });
  if (!cards.length) return 0;
  const { appUrl, ownerAlertEmails, sendMail } = await import("@/lib/mail");
  let raised = 0;
  for (const card of cards) {
    const marker = `SERVICE_OVERDUE ${card.id}`;
    const existing = await prisma.officeAlert.findFirst({ where: { kind: "SERVICE_OVERDUE", message: { contains: marker } }, select: { id: true } });
    if (existing) continue;
    const message = `${card.plate}: Oil Change ${card.number} is still open after 24 hours. ${marker}`;
    const inspection = await prisma.truckInspection.create({
      data: {
        truckId: card.truckId,
        plate: card.plate,
        driverName: card.driverName || "Job card",
        odometerKm: card.odometerKm || 0,
        inspectedById: card.openedById,
        hasDamage: true,
        items: {
          create: [{
            itemKey: "service-pending",
            label: "Service pending",
            status: "DAMAGED",
            note: message,
          }],
        },
      },
      include: { items: true },
    });
    await prisma.truckInspectionAlert.create({ data: { inspectionId: inspection.id, itemId: inspection.items[0].id, message } });
    await prisma.officeAlert.create({ data: { module: "INSPECTION", kind: "SERVICE_OVERDUE", message: `${message}. /inspection/${inspection.id}`, status: "OPEN" } });
    const to = ownerAlertEmails().join(", ");
    if (to) {
      await sendMail({
        to,
        subject: `${card.plate} service pending`,
        text: `${message}\n${appUrl()}/spares/jobs/${card.id}`,
        html: `<p>${message}</p><p><a href="${appUrl()}/spares/jobs/${card.id}">Open ${card.number}</a></p>`,
        kind: "inspection_damage",
      });
    }
    raised += 1;
  }
  return raised;
}

export async function readJobPhoto(file: FormDataEntryValue | null): Promise<{ bytes: Buffer; mime: string; name: string } | null> {
  if (!(file instanceof File) || file.size <= 0) return null;
  if (file.size > PHOTO_LIMIT) throw new OfficeError("Photo must be under 2 MB");
  return { bytes: Buffer.from(await file.arrayBuffer()), mime: file.type || "image/jpeg", name: file.name || "photo" };
}

export async function jobCardLookups() {
  const [trucks, drivers, people] = await Promise.all([
    prisma.truck.findMany({
      select: { id: true, registration: true, ownerName: true, truckCompany: true, transporterName: true, trailerPlate: true },
      orderBy: { registration: "asc" },
      take: 300,
    }),
    prisma.driver.findMany({ where: { active: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 300 }),
    prisma.spareJobPerson.findMany({ orderBy: { name: "asc" }, take: 300 }),
  ]);
  const openCards = await prisma.spareJobCard.findMany({
    where: { status: "OPEN", deletedAt: null },
    select: { id: true, number: true, truckId: true, plate: true },
  });
  const pendingService = await openServicePendingTruckIds();
  const visible = trucks
    .map((truck) => ({
      id: truck.id,
      registration: truck.registration,
      ownerName: truck.ownerName || truck.truckCompany || truck.transporterName || "",
      trailerNo: truck.trailerPlate || "",
      servicePending: pendingService.has(truck.id),
    }))
    .filter((truck) => !spareIsOutsideTruck({ ownerName: truck.ownerName }));
  const { lastDriversByTruck } = await import("@/server/last-drivers");
  const lastDrivers = await lastDriversByTruck(visible.map((truck) => truck.id));
  return {
    trucks: visible.map((truck) => ({
      ...truck,
      lastDriverName: lastDrivers[truck.id]?.lastDriverName || "",
      lastDriverPhone: lastDrivers[truck.id]?.lastDriverPhone || "",
    })),
    drivers,
    people,
    openCards,
  };
}

export async function jobCardPeople() {
  return prisma.spareJobPerson.findMany({ orderBy: { name: "asc" }, take: 300 });
}

export async function listOpenJobCardsForTruck(truckId: string) {
  return prisma.spareJobCard.findMany({
    where: { truckId, status: "OPEN", deletedAt: null },
    select: { id: true, number: true, plate: true },
    orderBy: { openedAt: "desc" },
  });
}

export async function listSpareJobCards(user: Principal, tab: SpareJobListTab = "all") {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  await raiseOverdueServiceAlerts().catch(() => 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const dayStart = new Date(`${today}T00:00:00+03:00`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const rows = await prisma.spareJobCard.findMany({
    where: {
      deletedAt: null,
      ...(tab === "closed"
        ? { status: "CLOSED", closedAt: { gte: dayStart, lt: dayEnd } }
        : { status: "OPEN" }),
      ...(tab === "mine" ? { openedById: user.id } : {}),
    },
    orderBy: { openedAt: "desc" },
    take: 80,
    select: {
      id: true,
      number: true,
      plate: true,
      ownerName: true,
      status: true,
      openedAt: true,
      closedAt: true,
      openedById: true,
      findings: true,
      workDone: true,
      jobType: true,
      noPartsNeeded: true,
      partsDone: true,
      timeOut: true,
      inspectionReport: true,
      signatures: { select: { role: true, paper: true, paperConfirmed: true } },
      issues: { select: { status: true, lines: { select: { oldPartReturned: true, oldPartQty: true, noOldPart: true, noOldPartReason: true, noOldPartApproved: true } } } },
    },
  });
  const openers = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.openedById))] } },
    select: { id: true, name: true },
  });
  const cards = rows.map((row) => {
    const step = spareJobCurrentStep({
      status: row.status,
      findings: row.findings,
      workDone: row.workDone,
      noPartsNeeded: row.noPartsNeeded,
      partsDone: row.partsDone,
      timeOut: row.timeOut,
      inspectionReport: row.inspectionReport,
      signatures: row.signatures,
      lines: row.issues.flatMap((issue) => issue.lines.map((line) => ({ ...line, status: issue.status }))),
    });
    const driverCollected = row.signatures.some((sig) => sig.role === "DRIVER_COLLECTION" && (!sig.paper || sig.paperConfirmed));
    const paperWaiting = row.signatures.some((sig) => sig.paper && !sig.paperConfirmed);
    return {
      id: row.id,
      number: row.number,
      plate: row.plate,
      ownerName: row.ownerName,
      status: row.status,
      openedAt: row.openedAt,
      openedByName: openers.find((person) => person.id === row.openedById)?.name || "Unknown",
      openFor: spareJobOpenFor(row.openedAt, row.closedAt || new Date()),
      overdue: spareJobOverdue(row.openedAt, row.status),
      step,
      jobType: row.jobType,
      servicePending: row.status === "OPEN" && row.jobType === "SERVICE",
      waitingForAli: spareJobWaitingForAli({ status: row.status, step, driverCollected, paperWaiting }),
    };
  });
  return tab === "ali" ? cards.filter((card) => card.waitingForAli) : cards;
}

export async function countOverdueJobCards(): Promise<number> {
  const rows = await prisma.spareJobCard.findMany({
    where: { deletedAt: null, status: "OPEN" },
    select: { openedAt: true, status: true },
  });
  return rows.filter((row) => spareJobOverdue(row.openedAt, row.status)).length;
}

export async function openSpareJobCard(user: Principal, input: {
  truckId: string;
  trailerNo?: string;
  driverName: string;
  driverPhone: string;
  odometerKm: string;
  complaint: string;
  photos: { bytes: Buffer; mime: string; name: string }[];
}) {
  if (!canOpenSpareJobCard(user)) throw new OfficeError("Only a Job card clerk, Spares manager, or admin can open a job card", 403);
  const store = await ensureSparesStore();
  const truck = await prisma.truck.findUnique({ where: { id: input.truckId } });
  if (!truck) throw new OfficeError("Choose a CK or NEXUS truck");
  const ownerName = (truck.ownerName || truck.truckCompany || truck.transporterName || "").trim();
  if (spareIsOutsideTruck({ ownerName })) throw new OfficeError("Job cards are only for CARGOKING EXPRESS LTD or YUSUF ABDULLAHI NEXUS trucks");
  const existing = await findOpenJobCardForTruck(truck.id);
  if (existing) throw new OfficeError(`${truck.registration} already has open job card ${existing.number}. Open that card to continue.`);
  const driverName = text(input.driverName);
  const driverPhone = text(input.driverPhone);
  const complaint = text(input.complaint);
  if (!driverName) throw new OfficeError("Enter the driver name");
  if (!complaint) throw new OfficeError("Enter the work description");
  const lastKm = await lastOdometer(truck.id);
  const odometerKm = Math.round(Number(input.odometerKm) || 0) || lastKm || 0;
  const year = new Date().getFullYear();
  const numbered = await nextJobNumber(year);
  try {
    const card = await prisma.spareJobCard.create({
      data: {
        storeId: store.id,
        number: numbered.number,
        year,
        seq: numbered.seq,
        truckId: truck.id,
        plate: truck.registration,
        ownerName,
        trailerNo: text(input.trailerNo) || truck.trailerPlate || "",
        driverName,
        driverPhone,
        odometerKm,
        odometerWarn: spareJobOdometerJumpWarn(odometerKm, lastKm),
        complaint,
        findings: complaint,
        workDone: complaint,
        openedById: user.id,
        photos: { create: input.photos.map((photo) => ({ kind: "BEFORE", mime: photo.mime, name: photo.name, bytes: Uint8Array.from(photo.bytes) })) },
      },
    });
    await rememberPerson("DRIVER", driverName, driverPhone);
    await recordStep(user, card.id, "Truck in");
    await audit(user, "CREATE", card.id, `Opened ${card.number} for ${card.plate}`);
    return card;
  } catch (error) {
    const again = await findOpenJobCardForTruck(truck.id);
    if (again) throw new OfficeError(`${truck.registration} already has open job card ${again.number}. Open that card to continue.`);
    throw error;
  }
}

async function loadCard(id: string) {
  const card = await prisma.spareJobCard.findUnique({
    where: { id },
    include: {
      photos: { select: { id: true, kind: true, name: true, mime: true } },
      signatures: true,
      issues: { include: { lines: { include: { part: true, tyres: true } } }, orderBy: { createdAt: "asc" } },
      changeRequests: { where: { status: "PENDING" } },
      stepEvents: { orderBy: { createdAt: "asc" }, take: 40 },
    },
  });
  if (!card || card.deletedAt) throw new OfficeError("Job card not found", 404);
  return card;
}

function assertOpen(card: { status: string }) {
  if (card.status === "CLOSED") throw new OfficeError("This job card is closed. Ask Super Admin to approve a change.");
}

export async function spareJobCardDetail(user: Principal, id: string) {
  if (!canSeeSpares(user) && !canSeeSpareJobCardRequests(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const card = await loadCard(id);
  const stepUserIds = [...new Set(card.stepEvents.map((event) => event.userId))];
  const [openedBy, approvedBy, closedBy, stepUsers] = await Promise.all([
    prisma.user.findUnique({ where: { id: card.openedById }, select: { name: true } }),
    card.approvedById ? prisma.user.findUnique({ where: { id: card.approvedById }, select: { name: true } }) : null,
    card.closedById ? prisma.user.findUnique({ where: { id: card.closedById }, select: { name: true } }) : null,
    stepUserIds.length ? prisma.user.findMany({ where: { id: { in: stepUserIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const seeCost = canSeeSpareCost(user);
  const lines = card.issues.flatMap((issue) => issue.lines.map((line) => ({
    id: line.id,
    issueId: issue.id,
    status: issue.status,
    partId: line.partId,
    code: line.part.code,
    name: line.part.name,
    qty: line.qty,
    unitPriceKes: line.unitPriceKes || line.part.sellPriceKes,
    oldPartQty: line.oldPartQty,
    oldPartReturned: line.oldPartReturned,
    noOldPart: line.noOldPart,
    noOldPartReason: line.noOldPartReason,
    noOldPartApproved: line.noOldPartApproved,
    hasOldPartPhoto: Boolean(line.oldPartPhotoBytes),
    consumable: spareIsConsumablePart(line.part.code),
    tyre: spareNeedsTyreSerial(line.part),
    tyres: line.tyres,
    oldTyreSerial: line.oldTyreSerial,
    handedOverAt: line.handedOverAt,
    ...(seeCost ? { costKes: line.unitCostKes || line.part.costKes } : {}),
  })));
  const step = spareJobCurrentStep({
    status: card.status,
    findings: card.findings,
    workDone: card.workDone,
    noPartsNeeded: card.noPartsNeeded,
    partsDone: card.partsDone,
    timeOut: card.timeOut,
    inspectionReport: card.inspectionReport,
    signatures: card.signatures,
    lines,
  });
  return {
    ...card,
    photos: card.photos,
    signatures: card.signatures.map((sig) => ({
      id: sig.id,
      role: sig.role,
      signerName: sig.signerName,
      signerPhone: sig.signerPhone,
      signedAt: sig.signedAt,
      paper: sig.paper,
      paperConfirmed: sig.paperConfirmed,
      hasImage: Boolean(sig.imageBytes),
      done: spareSignatureDone(sig),
    })),
    lines,
    step,
    overdue: spareJobOverdue(card.openedAt, card.status),
    openedByName: openedBy?.name || "Unknown",
    approvedByName: approvedBy?.name || "",
    closedByName: closedBy?.name || "",
    sameOpenerCloser: spareJobSameOpenerCloser(card.openedById, card.closedById),
    pendingChange: card.changeRequests[0] || null,
    stepEvents: card.stepEvents.map((event) => ({
      id: event.id,
      action: event.action,
      at: event.createdAt,
      userName: stepUsers.find((person) => person.id === event.userId)?.name || "Unknown",
    })),
    canOpen: canOpenSpareJobCard(user),
    canWork: canWorkSpareJobCard(user),
    canApprove: canApproveSpares(user),
    canClose: canCloseSpareJobCard(user, card.signatures.find((sig) => sig.role === "SUPERVISOR")?.signerName),
    seeCost,
    lastRecordedKm: await lastTruckRecordedKm(card.truckId),
    lastEngineHours: await lastTruckEngineHours(card.truckId),
    lastFinishedService: await lastFinishedService(card.truckId),
    today: nairobiToday(),
    lastServiceDateInput: card.lastServiceDate ? nairobiToday(card.lastServiceDate) : "",
    hasDashboardPhoto: card.photos.some((photo) => photo.kind === "DASHBOARD"),
    serviceJobNumber: card.serviceJobCardId
      ? (await prisma.spareJobCard.findUnique({ where: { id: card.serviceJobCardId }, select: { number: true } }))?.number || ""
      : "",
    parentJobNumber: card.parentJobCardId
      ? (await prisma.spareJobCard.findUnique({ where: { id: card.parentJobCardId }, select: { number: true } }))?.number || ""
      : "",
  };
}

export async function saveSpareJobWork(user: Principal, input: {
  id: string;
  mechanicName: string;
  mechanicPhone: string;
  findings: string;
  workDone: string;
}) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot update this job card", 403);
  const card = await loadCard(input.id);
  assertOpen(card);
  const mechanicName = text(input.mechanicName);
  const mechanicPhone = text(input.mechanicPhone);
  const findings = text(input.findings);
  const workDone = text(input.workDone);
  const description = workDone || findings;
  if (!description) throw new OfficeError("Enter the work description");
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { mechanicName: mechanicName || card.mechanicName, mechanicPhone: mechanicPhone || card.mechanicPhone, findings: description, workDone: description, complaint: description },
  });
  await rememberPerson("MECHANIC", mechanicName, mechanicPhone);
  await recordStep(user, card.id, "Mechanic findings and work");
  await audit(user, "UPDATE", card.id, `Saved findings on ${card.number}`);
}

export async function markSpareJobNoParts(user: Principal, id: string, form?: FormData) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot update this job card", 403);
  const card = await loadCard(id);
  assertOpen(card);
  if (card.issues.some((issue) => issue.status !== "REJECTED")) throw new OfficeError("Parts are already on this job card");
  await prisma.spareJobCard.update({ where: { id: card.id }, data: { noPartsNeeded: true, partsDone: true } });
  await recordStep(user, card.id, "No parts needed");
  await audit(user, "UPDATE", card.id, `No parts needed on ${card.number}`);
}

export async function confirmSpareJobParts(user: Principal, id: string, form?: FormData) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot update this job card", 403);
  const card = await loadCard(id);
  assertOpen(card);
  const live = card.issues.filter((issue) => issue.status !== "REJECTED").flatMap((issue) => issue.lines);
  if (!live.length) throw new OfficeError("Request a part, or tap No parts needed");
  const waiting = live.find((line) => !line.oldPartReturned && !(line.noOldPart && (line.noOldPartReason || "").trim()));
  if (waiting) throw new OfficeError("Record the old part, or say why there is no old part, before continuing");
  await prisma.spareJobCard.update({ where: { id: card.id }, data: { partsDone: true, noPartsNeeded: false } });
  await recordStep(user, card.id, "Parts done");
  await audit(user, "UPDATE", card.id, `Parts step finished on ${card.number}`);
}

export async function requestSpareJobPart(user: Principal, input: { jobCardId: string; partId: string; qty: string; customerId?: string; newTyresFitted?: string; tyres?: { serial: string; position: string; condition: string; oldSerial?: string }[] }) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot request parts for this job card", 403);
  const card = await loadCard(input.jobCardId);
  assertOpen(card);
  const part = await prisma.sparePart.findUnique({ where: { id: input.partId } });
  if (!part || part.deletedAt) throw new OfficeError("Choose a part");
  if (!spareHasApprovedPrice(part.sellPriceKes)) throw new OfficeError("No selling price yet, the manager must set a price");
  const qty = Math.round(Number(input.qty) || 0);
  if (qty <= 0) throw new OfficeError("Enter the quantity");
  const store = await ensureSparesStore();
  const stock = await prisma.spareStock.findUnique({ where: { storeId_partId: { storeId: store.id, partId: part.id } } });
  const { spareJobCardBillToOwner, spareJobPartRequestNote } = await import("@/lib/spares-jobs");
  const stockNote = spareJobPartRequestNote({ qty: stock?.qty ?? 0, sellPriceKes: part.sellPriceKes });
  if (stockNote) throw new OfficeError(stockNote);
  const ownerName = spareJobCardBillToOwner(card.ownerName);
  if (!ownerName) throw new OfficeError("This job card has no truck owner, so the bill-to cannot be set");
  const { SPARE_JOB_PART_ALREADY_PENDING, spareJobPendingPartLine } = await import("@/lib/spares-jobs");
  const pendingSame = spareJobPendingPartLine(
    card.issues.flatMap((issue) => issue.lines.map((line) => ({ ...line, status: issue.status }))),
    part.id,
  );
  if (pendingSame) throw new OfficeError(SPARE_JOB_PART_ALREADY_PENDING);
  const { requestSpareIssue } = await import("@/server/spares");
  const result = await requestSpareIssue(user, {
    customerId: input.customerId || "",
    truckId: card.truckId,
    plate: card.plate,
    jobCardId: card.id,
    jobCardNo: card.number,
    ownerName,
    kind: "ISSUE",
    payMode: "CREDIT",
    lines: [{ partId: part.id, qty: String(qty), tyres: input.tyres }],
    newTyresFitted: input.newTyresFitted,
    allowJobCardClerk: true,
  });
  await prisma.spareJobCard.update({ where: { id: card.id }, data: { noPartsNeeded: false, partsDone: false } });
  await recordStep(user, card.id, `Requested ${part.code}`);
  await audit(user, "CREATE", card.id, `Requested ${part.code} x${qty} on ${card.number}`);
  return result.issue;
}

export async function recordSpareOldPart(user: Principal, input: {
  lineId: string;
  qty: string;
  noOldPart: boolean;
  reason: string;
  photo?: { bytes: Buffer; mime: string; name: string } | null;
  oldTyreSerial?: string;
}) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot record an old part", 403);
  const line = await prisma.spareIssueLine.findUnique({ where: { id: input.lineId }, include: { issue: true, part: true } });
  if (!line || !line.issue.jobCardId) throw new OfficeError("That part is not on a job card");
  const card = await loadCard(line.issue.jobCardId);
  assertOpen(card);
  if (input.noOldPart) {
    const reason = text(input.reason);
    if (!reason) throw new OfficeError("Enter why there is no old part");
    await prisma.spareIssueLine.update({
      where: { id: line.id },
      data: { noOldPart: true, noOldPartReason: reason, noOldPartApproved: false, oldPartReturned: false, oldPartQty: 0 },
    });
    await recordStep(user, card.id, `No old part ${line.part.code}`);
    await audit(user, "UPDATE", card.id, `No old part for ${line.part.code} on ${card.number}: ${reason}`);
    return;
  }
  const qty = Math.round(Number(input.qty) || 0);
  if (qty <= 0) throw new OfficeError("Enter the old part quantity");
  if (!input.photo) throw new OfficeError("Add a photo of the old part");
  const { normalizeTyreSerial } = await import("@/lib/tyres");
  const oldTyreSerial = spareNeedsTyreSerial(line.part) ? normalizeTyreSerial(input.oldTyreSerial || "") : "";
  await prisma.spareIssueLine.update({
    where: { id: line.id },
    data: {
      oldPartReturned: true,
      oldPartQty: qty,
      noOldPart: false,
      noOldPartReason: null,
      noOldPartApproved: false,
      oldTyreSerial: oldTyreSerial || null,
      oldPartPhotoMime: input.photo.mime,
      oldPartPhotoName: input.photo.name,
      oldPartPhotoBytes: Uint8Array.from(input.photo.bytes),
    },
  });
  await recordStep(user, card.id, `Old part back ${line.part.code}`);
  await audit(user, "UPDATE", card.id, `Old part returned for ${line.part.code} x${qty} on ${card.number}`);
}

export async function approveSpareNoOldPart(user: Principal, lineId: string) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve no old part", 403);
  const line = await prisma.spareIssueLine.findUnique({ where: { id: lineId }, include: { issue: true, part: true } });
  if (!line?.noOldPart) throw new OfficeError("No old-part request is waiting");
  await prisma.spareIssueLine.update({
    where: { id: line.id },
    data: { noOldPartApproved: true, noOldPartById: user.id },
  });
  if (line.issue.jobCardId) await audit(user, "APPROVE", line.issue.jobCardId, `Approved no old part for ${line.part.code}`);
}

export async function saveSpareJobSignature(user: Principal, input: {
  jobCardId: string;
  role: string;
  signerName: string;
  signerPhone?: string;
  image?: { bytes: Buffer; mime: string; name: string } | null;
  paper?: boolean;
}) {
  if (!canWorkSpareJobCard(user) && !(input.role === "SPARES_MANAGER" && canApproveSpares(user))) {
    throw new OfficeError("You cannot collect this signature", 403);
  }
  const card = await loadCard(input.jobCardId);
  assertOpen(card);
  const role = SPARE_JOB_SIGNATURES.find((row) => row.role === input.role)?.role;
  if (!role) throw new OfficeError("Choose the signature");
  if (role === "SPARES_MANAGER" && !canApproveSpares(user)) throw new OfficeError("Only the Spares manager or admin can sign as AYG Spares Manager", 403);
  const signerName = text(input.signerName) || (role === "SPARES_MANAGER" ? user.name : "");
  if (!signerName) throw new OfficeError("Enter the signer name");
  if (!input.paper && !input.image) throw new OfficeError("Capture the signature on the phone");
  if (role === "SUPERVISOR") {
    const supervisorName = signerName;
    const supervisorPhone = text(input.signerPhone);
    await prisma.spareJobCard.update({ where: { id: card.id }, data: { supervisorName, supervisorPhone } });
    await rememberPerson("SUPERVISOR", supervisorName, supervisorPhone);
  }
  if (role === "MECHANIC") {
    await prisma.spareJobCard.update({ where: { id: card.id }, data: { mechanicName: signerName, mechanicPhone: text(input.signerPhone) } });
    await rememberPerson("MECHANIC", signerName, text(input.signerPhone));
  }
  await prisma.spareJobSignature.upsert({
    where: { jobCardId_role: { jobCardId: card.id, role } },
    update: {
      signerName,
      signerPhone: text(input.signerPhone),
      signedAt: new Date(),
      paper: Boolean(input.paper),
      paperConfirmed: false,
      paperConfirmedById: null,
      paperConfirmedAt: null,
      imageMime: input.image?.mime || null,
      imageBytes: input.image ? Uint8Array.from(input.image.bytes) : null,
    },
    create: {
      jobCardId: card.id,
      role,
      signerName,
      signerPhone: text(input.signerPhone),
      paper: Boolean(input.paper),
      imageMime: input.image?.mime || null,
      imageBytes: input.image ? Uint8Array.from(input.image.bytes) : null,
    },
  });
  await recordStep(user, card.id, `${input.paper ? "Paper" : "Signed"} ${role}`);
  await audit(user, "UPDATE", card.id, `${input.paper ? "Paper signature" : "Signature"} ${role} on ${card.number} by ${signerName}`);
}

export async function saveSpareJobPaperAll(user: Principal, jobCardId: string, image: { bytes: Buffer; mime: string; name: string }) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot upload the paper job card", 403);
  const card = await loadCard(jobCardId);
  assertOpen(card);
  const missing = SPARE_JOB_SIGNATURES.filter((row) => !card.signatures.some((sig) => sig.role === row.role));
  if (!missing.length) throw new OfficeError("Every signature is already on this job card");
  for (const row of missing) {
    await prisma.spareJobSignature.create({
      data: {
        jobCardId: card.id,
        role: row.role,
        signerName: row.role === "DRIVER_HANDOVER" ? card.driverName : row.role === "MECHANIC" ? (card.mechanicName || "Mechanic") : row.role === "SUPERVISOR" ? (card.supervisorName || "Supervisor") : user.name,
        paper: true,
        imageMime: image.mime,
        imageBytes: Uint8Array.from(image.bytes),
      },
    });
  }
  await prisma.spareJobPhoto.create({
    data: { jobCardId: card.id, kind: "PAPER", mime: image.mime, name: image.name, bytes: Uint8Array.from(image.bytes) },
  });
  await audit(user, "UPDATE", card.id, `Uploaded one paper sheet for missing signatures on ${card.number}`);
}

export async function confirmSpareJobPaper(user: Principal, jobCardId: string) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can confirm the paper upload", 403);
  const card = await loadCard(jobCardId);
  const paper = card.signatures.filter((sig) => sig.paper && !sig.paperConfirmed);
  if (!paper.length) throw new OfficeError("No paper signatures are waiting");
  await prisma.spareJobSignature.updateMany({
    where: { jobCardId: card.id, paper: true, paperConfirmed: false },
    data: { paperConfirmed: true, paperConfirmedById: user.id, paperConfirmedAt: new Date() },
  });
  await audit(user, "APPROVE", card.id, `Confirmed paper signatures on ${card.number}`);
}

export async function addSpareJobAfterPhotos(user: Principal, jobCardId: string, photos: { bytes: Buffer; mime: string; name: string }[]) {
  if (!canWorkSpareJobCard(user)) throw new OfficeError("You cannot add photos", 403);
  const card = await loadCard(jobCardId);
  assertOpen(card);
  if (!photos.length) throw new OfficeError("Add an after photo");
  await prisma.spareJobPhoto.createMany({
    data: photos.map((photo) => ({ jobCardId: card.id, kind: "AFTER", mime: photo.mime, name: photo.name, bytes: Uint8Array.from(photo.bytes) })),
  });
  await recordStep(user, card.id, "After photos");
  await audit(user, "UPDATE", card.id, `Added after photos on ${card.number}`);
}

export async function approveSpareJobParts(user: Principal, jobCardId: string) {
  if (!canApproveSpares(user)) throw new OfficeError("Only a Spares manager or admin can approve parts", 403);
  const card = await loadCard(jobCardId);
  assertOpen(card);
  const { decideSpareIssue } = await import("@/server/spares");
  for (const issue of card.issues.filter((row) => row.status === "PENDING")) {
    for (const line of issue.lines) {
      if (line.noOldPart && !line.noOldPartApproved) await approveSpareNoOldPart(user, line.id);
    }
    await decideSpareIssue(user, issue.id, "approve", true, "", true);
  }
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { approvedById: user.id, approvedAt: new Date() },
  });
  await recordStep(user, card.id, "Approved parts");
  await audit(user, "APPROVE", card.id, `Approved parts on ${card.number}`);
}

export async function saveSpareJobInspectionReport(user: Principal, jobCardId: string, report: string, form?: FormData) {
  const card = await loadCard(jobCardId);
  assertOpen(card);
  if (!canCloseSpareJobCard(user, card.signatures.find((sig) => sig.role === "SUPERVISOR")?.signerName)) {
    throw new OfficeError("Only a job card clerk, the supervisor, or an admin can write the inspection report", 403);
  }
  const inspectionReport = text(report);
  const issue = spareJobInspectionIssue(inspectionReport);
  if (issue) throw new OfficeError(issue);
  await prisma.spareJobCard.update({ where: { id: card.id }, data: { inspectionReport } });
  await recordStep(user, card.id, "Inspection report");
  await audit(user, "UPDATE", card.id, `Saved inspection report on ${card.number}`);
}

export async function openSpareOilChangeJob(user: Principal, input: {
  jobCardId: string;
  report: string;
  odometerKm: string;
  engineHours: string;
  lastServiceDate: string;
  lastServiceOdometerKm: string;
  serviceNote: string;
  dashboardPhoto?: { bytes: Buffer; mime: string; name: string } | null;
}) {
  const card = await loadCard(input.jobCardId);
  assertOpen(card);
  if (!canCloseSpareJobCard(user, card.signatures.find((sig) => sig.role === "SUPERVISOR")?.signerName)) {
    throw new OfficeError("Only a job card clerk, the supervisor, or an admin can raise the Oil Change job card", 403);
  }
  const inspectionReport = text(input.report) || card.inspectionReport;
  const reportIssue = spareJobInspectionIssue(inspectionReport);
  if (reportIssue) throw new OfficeError(reportIssue);
  const lastKm = await lastTruckRecordedKm(card.truckId);
  const odometerKm = Math.round(Number(input.odometerKm) || 0);
  const lastServiceKmRaw = text(input.lastServiceOdometerKm);
  const lastServiceKm = lastServiceKmRaw ? Math.round(Number(lastServiceKmRaw) || 0) : null;
  const today = nairobiToday();
  const formIssue = spareServiceFormIssue({
    lastServiceDate: text(input.lastServiceDate),
    lastServiceKm,
    currentKm: odometerKm,
    lastRecordedKm: lastKm,
    today,
  });
  if (formIssue) throw new OfficeError(formIssue);
  const hoursRaw = text(input.engineHours);
  const engineHours = hoursRaw ? Math.round(Number(hoursRaw) || 0) : null;
  const lastHours = await lastTruckEngineHours(card.truckId);
  const hoursIssue = spareJobEngineHoursIssue(engineHours, lastHours);
  if (hoursIssue) throw new OfficeError(hoursIssue);
  if (!input.dashboardPhoto) throw new OfficeError("Add a dashboard photo showing the mileage");
  const since = spareServiceSince({
    currentKm: odometerKm,
    lastServiceKm,
    lastServiceDate: text(input.lastServiceDate),
    today,
  });
  const serviceNote = text(input.serviceNote);
  const lastServiceDate = new Date(`${text(input.lastServiceDate)}T12:00:00+03:00`);
  const serviceFields = {
    inspectionReport,
    serviceDue: true as const,
    serviceOdometerKm: odometerKm,
    serviceEngineHours: engineHours,
    engineHours: engineHours ?? card.engineHours,
    odometerKm,
    lastServiceDate,
    lastServiceOdometerKm: lastServiceKm,
    serviceKmSince: since.km,
    serviceDaysSince: since.days,
    serviceNote,
    serviceConfirmedBy: "",
  };

  const existing = card.serviceJobCardId
    ? await prisma.spareJobCard.findFirst({ where: { id: card.serviceJobCardId, deletedAt: null }, select: { id: true, number: true, status: true } })
    : await findOpenOilChangeCard(card.truckId, card.id);
  if (existing && existing.status !== "CLOSED") {
    await prisma.spareJobCard.update({
      where: { id: card.id },
      data: { ...serviceFields, serviceJobCardId: existing.id },
    });
    if (input.dashboardPhoto) {
      await prisma.spareJobPhoto.create({
        data: { jobCardId: card.id, kind: "DASHBOARD", mime: input.dashboardPhoto.mime, name: input.dashboardPhoto.name, bytes: Uint8Array.from(input.dashboardPhoto.bytes) },
      });
    }
    await recordTruckService({
      truckId: card.truckId,
      lastServiceDate,
      lastServiceKm: lastServiceKm,
      sourceJobCardId: card.id,
      recordedById: user.id,
    });
    return { card, oilChange: existing, linkedExisting: true };
  }

  const year = new Date().getFullYear();
  const numbered = await nextJobNumber(year);
  const oilChange = await prisma.spareJobCard.create({
    data: {
      storeId: card.storeId,
      number: numbered.number,
      year,
      seq: numbered.seq,
      truckId: card.truckId,
      plate: card.plate,
      ownerName: card.ownerName,
      trailerNo: card.trailerNo,
      driverName: card.driverName,
      driverPhone: card.driverPhone,
      odometerKm,
      engineHours,
      odometerWarn: spareJobOdometerJumpWarn(odometerKm, lastKm),
      complaint: serviceNote || SPARE_JOB_OIL_CHANGE_WORK,
      findings: SPARE_JOB_OIL_CHANGE_WORK,
      workDone: SPARE_JOB_OIL_CHANGE_WORK,
      jobType: "SERVICE",
      parentJobCardId: card.id,
      openedById: user.id,
      lastServiceDate,
      lastServiceOdometerKm: lastServiceKm,
      serviceOdometerKm: odometerKm,
      serviceEngineHours: engineHours,
      serviceKmSince: since.km,
      serviceDaysSince: since.days,
      serviceNote,
      photos: input.dashboardPhoto ? { create: { kind: "DASHBOARD", mime: input.dashboardPhoto.mime, name: input.dashboardPhoto.name, bytes: Uint8Array.from(input.dashboardPhoto.bytes) } } : undefined,
    },
  });
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { ...serviceFields, serviceJobCardId: oilChange.id },
  });
  if (input.dashboardPhoto) {
    await prisma.spareJobPhoto.create({
      data: { jobCardId: card.id, kind: "DASHBOARD", mime: input.dashboardPhoto.mime, name: input.dashboardPhoto.name, bytes: Uint8Array.from(input.dashboardPhoto.bytes) },
    });
  }
  await recordTruckService({
    truckId: card.truckId,
    lastServiceDate,
    lastServiceKm: lastServiceKm,
    sourceJobCardId: card.id,
    recordedById: user.id,
  });
  await recordStep(user, card.id, `Service raised: ${oilChange.number}`);
  await recordStep(user, oilChange.id, "Truck in");
  await audit(user, "CREATE", oilChange.id, `Opened ${oilChange.number} Oil Change for ${oilChange.plate} from ${card.number}`);
  return { card, oilChange, linkedExisting: false };
}

export async function finishSpareJobCard(user: Principal, jobCardId: string, report: string, form?: FormData) {
  const card = await loadCard(jobCardId);
  assertOpen(card);
  if (!canCloseSpareJobCard(user, card.signatures.find((sig) => sig.role === "SUPERVISOR")?.signerName)) {
    throw new OfficeError("Only a job card clerk, the supervisor, or an admin can finish a job card", 403);
  }
  const inspectionReport = text(report) || card.inspectionReport;
  if (card.jobType === "SERVICE") {
    const reportIssue = spareJobInspectionIssue(inspectionReport);
    if (reportIssue) throw new OfficeError(reportIssue);
    const lastKm = await lastTruckRecordedKm(card.truckId);
    const readingRaw = text(form ? String(form.get("odometerKm") || "") : "");
    const reading = readingRaw ? Math.round(Number(readingRaw) || 0) : (card.serviceOdometerKm || card.odometerKm);
    const odoIssue = spareJobOdometerIssue(reading, lastKm);
    if (odoIssue) throw new OfficeError(odoIssue);
    const photo = form ? await readJobPhoto(form.get("dashboardPhoto")) : null;
    const existingPhoto = await prisma.spareJobPhoto.findFirst({ where: { jobCardId: card.id, kind: "DASHBOARD" }, select: { id: true } });
    if (!photo && !existingPhoto) throw new OfficeError("Add a dashboard photo showing the mileage");
    if (photo) {
      await prisma.spareJobPhoto.create({
        data: { jobCardId: card.id, kind: "DASHBOARD", mime: photo.mime, name: photo.name, bytes: Uint8Array.from(photo.bytes) },
      });
    }
    await prisma.spareJobCard.update({
      where: { id: card.id },
      data: { inspectionReport, odometerKm: reading, serviceOdometerKm: reading },
    });
    await recordTruckService({
      truckId: card.truckId,
      lastServiceDate: new Date(`${nairobiToday()}T12:00:00+03:00`),
      lastServiceKm: reading,
      sourceJobCardId: card.id,
      recordedById: user.id,
    });
    await closeSpareJobCard(user, jobCardId);
    return;
  }
  const dueRaw = form ? String(form.get("serviceDue") || "") : "";
  const serviceDue = dueRaw === "yes" ? true : dueRaw === "no" ? false : card.serviceDue;
  const confirmedBy = text(form ? String(form.get("confirmedBy") || "") : "") || card.serviceConfirmedBy;
  const lastKm = await lastTruckRecordedKm(card.truckId);
  const lastServiceDateText = text(form ? String(form.get("lastServiceDate") || "") : "") || (card.lastServiceDate ? nairobiToday(card.lastServiceDate) : "");
  const lastServiceKmRaw = text(form ? String(form.get("lastServiceOdometerKm") || "") : "");
  const lastServiceKm = lastServiceKmRaw ? Math.round(Number(lastServiceKmRaw) || 0) : card.lastServiceOdometerKm;
  const issue = spareJobFinishIssue({
    report: inspectionReport,
    serviceDue: serviceDue ?? null,
    confirmedBy,
    serviceJobCardId: card.serviceJobCardId,
    odometerKm: card.serviceOdometerKm,
    lastKm,
    lastServiceDate: lastServiceDateText,
    lastServiceKm,
    today: nairobiToday(),
  });
  if (issue) throw new OfficeError(issue);
  if (!serviceDue && spareRequireLastServiceMileage() && !(lastServiceKm && lastServiceKm > 0)) {
    throw new OfficeError("Enter the mileage reading at that service");
  }
  if (serviceDue && card.serviceJobCardId) {
    const linked = await prisma.spareJobCard.findFirst({ where: { id: card.serviceJobCardId, deletedAt: null }, select: { id: true } });
    if (!linked) throw new OfficeError("Open the Oil Change job card before finishing");
  }
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: {
      inspectionReport,
      serviceDue,
      serviceConfirmedBy: serviceDue ? "" : confirmedBy,
      lastServiceDate: lastServiceDateText ? new Date(`${lastServiceDateText}T12:00:00+03:00`) : card.lastServiceDate,
      lastServiceOdometerKm: lastServiceKm,
    },
  });
  if (!serviceDue && lastServiceDateText) {
    await recordTruckService({
      truckId: card.truckId,
      lastServiceDate: new Date(`${lastServiceDateText}T12:00:00+03:00`),
      lastServiceKm: lastServiceKm && lastServiceKm > 0 ? lastServiceKm : null,
      sourceJobCardId: card.id,
      recordedById: user.id,
    });
  }
  if (!serviceDue && confirmedBy) await rememberPerson("CONFIRMED", confirmedBy, "");
  await closeSpareJobCard(user, jobCardId);
}

export async function closeSpareJobCard(user: Principal, jobCardId: string, form?: FormData) {
  const card = await loadCard(jobCardId);
  assertOpen(card);
  const supervisorName = card.signatures.find((sig) => sig.role === "SUPERVISOR")?.signerName;
  if (!canCloseSpareJobCard(user, supervisorName)) throw new OfficeError("Only a job card clerk, the supervisor, or an admin can close a job card", 403);
  const detail = await spareJobCardDetail(user, jobCardId);
  if (detail.signatures.some((sig) => sig.paper && !sig.paperConfirmed)) {
    throw new OfficeError("Confirm the paper upload matches before closing");
  }
  for (const row of SPARE_JOB_SIGNATURES) {
    if (!detail.signatures.some((sig) => sig.role === row.role && sig.done)) {
      throw new OfficeError(`Cannot close until ${row.label} is signed`);
    }
  }
  if (detail.lines.some((line) => line.status === "PENDING")) throw new OfficeError("Approve or reject the parts before closing");
  if (detail.lines.some((line) => line.status !== "REJECTED" && !spareOldPartReady(line))) {
    throw new OfficeError("Record the old part return, or approve No old part, before closing");
  }
  const reportIssue = spareJobInspectionIssue(card.inspectionReport || "");
  if (reportIssue) throw new OfficeError(reportIssue);
  if (card.jobType === "SERVICE") {
    if (!(card.serviceOdometerKm && card.serviceOdometerKm > 0)) throw new OfficeError("Enter the odometer at service");
    const photo = await prisma.spareJobPhoto.findFirst({ where: { jobCardId: card.id, kind: "DASHBOARD" }, select: { id: true } });
    if (!photo) throw new OfficeError("Add a dashboard photo showing the mileage");
  } else {
  if (card.serviceDue == null) throw new OfficeError("Choose whether service is due");
  if (card.serviceDue && !card.serviceJobCardId) throw new OfficeError("Open the Oil Change job card before finishing");
  if (!card.serviceDue && !(card.serviceConfirmedBy || "").trim()) throw new OfficeError("Enter who confirmed that service is not due");
  if (!card.serviceDue && !card.lastServiceDate) throw new OfficeError("Enter when the last service was done");
  if (!card.serviceDue && spareRequireLastServiceMileage() && !(card.lastServiceOdometerKm && card.lastServiceOdometerKm > 0)) {
    throw new OfficeError("Enter the mileage reading at that service");
  }
  }
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { status: "CLOSED", closedById: user.id, closedAt: new Date(), timeOut: card.timeOut || new Date() },
  });
  await recordStep(user, card.id, "Closed");
  await audit(user, "UPDATE", card.id, `Closed ${card.number}`);
}

export async function requestSpareJobChange(user: Principal, jobCardId: string, reason: string) {
  if (!canWorkSpareJobCard(user) && !isSparesManager(user)) throw new OfficeError("You cannot request a change", 403);
  const card = await loadCard(jobCardId);
  if (card.status !== "CLOSED") throw new OfficeError("Only a closed job card needs a change request");
  if (!text(reason)) throw new OfficeError("Enter a reason for this change");
  if (card.changeRequests.length) throw new OfficeError("A change is already waiting for Super Admin");
  await prisma.spareJobChangeRequest.create({
    data: { jobCardId: card.id, reason: text(reason), requestedById: user.id },
  });
  await audit(user, "UPDATE", card.id, `Change requested on ${card.number}: ${text(reason)}`);
}

export async function decideSpareJobChange(user: Principal, requestId: string, decision: "approve" | "reject") {
  if (!isSuperAdmin(user)) throw new OfficeError("Only Super Admin can approve a job card change", 403);
  const row = await prisma.spareJobChangeRequest.findUnique({ where: { id: requestId } });
  if (!row || row.status !== "PENDING") throw new OfficeError("That change is no longer waiting");
  await prisma.spareJobChangeRequest.update({
    where: { id: row.id },
    data: { status: decision === "approve" ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date() },
  });
  if (decision === "approve") {
    await prisma.spareJobCard.update({
      where: { id: row.jobCardId },
      data: { status: "OPEN", closedById: null, closedAt: null },
    });
  }
  await audit(user, decision === "approve" ? "APPROVE" : "REJECT", row.jobCardId, `${decision === "approve" ? "Approved" : "Rejected"} change on job card`);
}

export async function listPendingSpareJobChanges(user: Principal) {
  if (!isSuperAdmin(user) && !isAdmin(user)) return [];
  return prisma.spareJobChangeRequest.findMany({
    where: { status: "PENDING" },
    include: { jobCard: { select: { number: true, plate: true } } },
    orderBy: { requestedAt: "asc" },
  });
}

export async function spareJobPhoto(user: Principal, id: string) {
  if (!canSeeSpares(user)) throw new OfficeError("Not allowed", 403);
  const photo = await prisma.spareJobPhoto.findUnique({ where: { id } });
  if (!photo) throw new OfficeError("Photo not found", 404);
  return photo;
}

export async function spareJobSignatureImage(user: Principal, id: string) {
  if (!canSeeSpares(user)) throw new OfficeError("Not allowed", 403);
  const sig = await prisma.spareJobSignature.findUnique({ where: { id } });
  if (!sig?.imageBytes) throw new OfficeError("Signature not found", 404);
  return sig;
}

export async function spareOldPartPhoto(user: Principal, lineId: string) {
  if (!canSeeSpares(user)) throw new OfficeError("Not allowed", 403);
  const line = await prisma.spareIssueLine.findUnique({ where: { id: lineId } });
  if (!line?.oldPartPhotoBytes) throw new OfficeError("Photo not found", 404);
  return line;
}

export async function spareJobCardPdfData(user: Principal, id: string) {
  const detail = await spareJobCardDetail(user, id);
  const photos = await prisma.spareJobPhoto.findMany({ where: { jobCardId: id }, select: { kind: true, bytes: true, mime: true } });
  const signatures = await prisma.spareJobSignature.findMany({ where: { jobCardId: id } });
  return { detail, photos, signatures };
}

export async function spareJobAntiTheftReport(user: Principal) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const cards = await prisma.spareJobCard.findMany({
    where: { deletedAt: null },
    include: {
      issues: { include: { lines: { include: { part: true } } } },
      signatures: true,
    },
    orderBy: { openedAt: "desc" },
  });
  const byTruck = new Map<string, { plate: string; qty: number; firstKm: number; lastKm: number }>();
  const byMechanic = new Map<string, number>();
  const missingOld: { number: string; plate: string; code: string; name: string }[] = [];
  const repeats: { number: string; plate: string; code: string }[] = [];
  const seenPart = new Map<string, string>();
  for (const card of cards) {
    if (card.mechanicName) byMechanic.set(card.mechanicName, (byMechanic.get(card.mechanicName) || 0) + 1);
    const truck = byTruck.get(card.plate) || { plate: card.plate, qty: 0, firstKm: card.odometerKm, lastKm: card.odometerKm };
    truck.firstKm = Math.min(truck.firstKm, card.odometerKm);
    truck.lastKm = Math.max(truck.lastKm, card.odometerKm);
    for (const issue of card.issues.filter((row) => row.status === "APPROVED")) {
      for (const line of issue.lines) {
        truck.qty += line.qty;
        if (!spareOldPartReady(line)) missingOld.push({ number: card.number, plate: card.plate, code: line.part.code, name: line.part.name });
        const key = `${card.plate}:${line.partId}`;
        if (seenPart.has(key)) repeats.push({ number: card.number, plate: card.plate, code: line.part.code });
        else seenPart.set(key, card.number);
      }
    }
    byTruck.set(card.plate, truck);
  }
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(cards.flatMap((card) => [card.openedById, card.closedById || ""]).filter(Boolean))] } },
    select: { id: true, name: true },
  });
  const nameOf = (id: string | null) => users.find((row) => row.id === id)?.name || "—";
  return {
    perTruck: [...byTruck.values()].map((row) => ({
      plate: row.plate,
      qty: row.qty,
      km: Math.max(0, row.lastKm - row.firstKm),
      perTenThousand: sparePartsPerTenThousandKm(row.qty, Math.max(0, row.lastKm - row.firstKm)),
    })),
    repeats,
    missingOld,
    mechanics: [...byMechanic.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    open: cards.filter((card) => card.status === "OPEN").map((card) => ({
      id: card.id,
      number: card.number,
      plate: card.plate,
      overdue: spareJobOverdue(card.openedAt, card.status),
      openedAt: card.openedAt,
    })),
    samePerson: cards.filter((card) => spareJobSameOpenerCloser(card.openedById, card.closedById)).map((card) => ({
      id: card.id,
      number: card.number,
      plate: card.plate,
      name: nameOf(card.openedById),
    })),
  };
}

export function isJobSignatureRole(value: string): value is SpareJobSignatureRole {
  return SPARE_JOB_SIGNATURES.some((row) => row.role === value);
}

export type SpareJobCardPartRequestRow = {
  lineId: string;
  jobCardId: string;
  jobCardNo: string;
  truckId: string;
  plate: string;
  ownerName: string;
  partId: string;
  code: string;
  name: string;
  qty: number;
  oldPartLabel: "recorded ✓" | "No old part pending" | "missing";
  requestStatus: "Waiting approval" | "Approved, ready to hand over" | "Handed over";
  handedOverAt: Date | null;
  href: string;
};

export async function listSpareJobCardPartRequests(user: Principal): Promise<SpareJobCardPartRequestRow[]> {
  if (!canSeeSpareJobCardRequests(user)) throw new OfficeError("Not allowed", 403);
  const cards = await prisma.spareJobCard.findMany({
    where: { status: "OPEN", deletedAt: null },
    include: {
      issues: {
        where: { deletedAt: null, status: { not: "REJECTED" } },
        include: { lines: { include: { part: { select: { id: true, code: true, name: true } } } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { openedAt: "desc" },
  });
  const rows: SpareJobCardPartRequestRow[] = [];
  for (const card of cards) {
    for (const issue of card.issues) {
      for (const line of issue.lines) {
        rows.push({
          lineId: line.id,
          jobCardId: card.id,
          jobCardNo: card.number,
          truckId: card.truckId,
          plate: card.plate,
          ownerName: card.ownerName,
          partId: line.partId,
          code: line.part.code,
          name: line.part.name,
          qty: line.qty,
          oldPartLabel: spareJobCardOldPartLabel(line),
          requestStatus: spareJobCardRequestStatus({ status: issue.status, handedOver: Boolean(line.handedOverAt) }),
          handedOverAt: line.handedOverAt,
          href: `/spares/jobs/${card.id}?parts=1#parts`,
        });
      }
    }
  }
  return rows;
}

export async function listSpareJobCardHandoverRequests(user: Principal): Promise<SpareJobCardPartRequestRow[]> {
  const rows = await listSpareJobCardPartRequests(user);
  return rows.filter((row) => row.requestStatus === "Approved, ready to hand over");
}

export async function markSpareJobPartHandedOver(user: Principal, lineId: string) {
  if (!canHandOverSpareJobPart(user)) throw new OfficeError("You cannot mark this part handed over", 403);
  const line = await prisma.spareIssueLine.findUnique({
    where: { id: lineId },
    include: { issue: true, part: true },
  });
  if (!line || !line.issue.jobCardId || line.issue.deletedAt) throw new OfficeError("That job card part was not found", 404);
  if (line.issue.status !== "APPROVED") throw new OfficeError("Approve the part before handing it over");
  if (line.handedOverAt) throw new OfficeError("This part is already handed over");
  const card = await loadCard(line.issue.jobCardId);
  await prisma.spareIssueLine.update({
    where: { id: line.id },
    data: { handedOverAt: new Date(), handedOverById: user.id },
  });
  await recordStep(user, card.id, `Handed over ${line.part.code}`);
  await audit(user, "UPDATE", card.id, `Handed over ${line.part.code} on ${card.number}`);
  return card;
}

export async function findOpenJobCardPartRequest(input: { truckId?: string | null; plate?: string; partId: string }) {
  const truckId = (input.truckId || "").trim();
  const plate = (input.plate || "").trim();
  if (!input.partId || (!truckId && !plate)) return null;
  const card = await prisma.spareJobCard.findFirst({
    where: {
      status: "OPEN",
      deletedAt: null,
      ...(truckId ? { truckId } : { plate }),
      issues: { some: { deletedAt: null, status: { not: "REJECTED" }, lines: { some: { partId: input.partId } } } },
    },
    select: { id: true, number: true },
    orderBy: { openedAt: "desc" },
  });
  return card;
}
