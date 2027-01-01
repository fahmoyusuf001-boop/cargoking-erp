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
  spareJobOdometerIssue,
  spareJobOdometerJumpWarn,
  spareJobOpenFor,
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
  const visible = trucks
    .map((truck) => ({
      id: truck.id,
      registration: truck.registration,
      ownerName: truck.ownerName || truck.truckCompany || truck.transporterName || "",
      trailerNo: truck.trailerPlate || "",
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
  if (!driverPhone) throw new OfficeError("Enter the driver phone");
  if (!complaint) throw new OfficeError("Enter the driver complaint");
  const odometerKm = Math.round(Number(input.odometerKm) || 0);
  const lastKm = await lastOdometer(truck.id);
  const odoIssue = spareJobOdometerIssue(odometerKm, lastKm);
  if (odoIssue) throw new OfficeError(odoIssue);
  if (!input.photos.length) throw new OfficeError("Add at least one before photo");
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
    canClose: canCloseSpareJobCard(user),
    seeCost,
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
  if (!mechanicName) throw new OfficeError("Enter the mechanic name");
  if (!mechanicPhone) throw new OfficeError("Enter the mechanic phone");
  if (!findings) throw new OfficeError("Enter the mechanic findings");
  if (!workDone) throw new OfficeError("Enter the work done");
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { mechanicName, mechanicPhone, findings, workDone },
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
  if (form) await saveJobCardTyreAnswer(user, card, form);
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
  if (form) await saveJobCardTyreAnswer(user, card, form);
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
  if (!spareNeedsTyreSerial(part)) {
    const fitted = (input.newTyresFitted || "").trim().toUpperCase();
    if (fitted !== "YES" && fitted !== "NO") throw new OfficeError("Answer New tyres fitted? with YES or NO");
    if (fitted === "YES") {
      const { parseTyreIssueDrafts, tyreIssueDraftIssue } = await import("@/lib/tyres");
      const drafts = parseTyreIssueDrafts((input.tyres || []).length, (input.tyres || []).map((row) => row.serial), (input.tyres || []).map((row) => row.position), (input.tyres || []).map((row) => row.condition), (input.tyres || []).map((row) => row.oldSerial || ""));
      const draftIssue = tyreIssueDraftIssue(drafts);
      if (draftIssue) throw new OfficeError(draftIssue);
      const { applyTyreFitmentDrafts } = await import("@/server/tyres");
      await applyTyreFitmentDrafts(user, { truckId: card.truckId, plate: card.plate, jobCardId: card.id, odometerKm: card.odometerKm, drafts });
    }
  }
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
    if (!supervisorPhone) throw new OfficeError("Enter the supervisor phone");
    await prisma.spareJobCard.update({ where: { id: card.id }, data: { supervisorName, supervisorPhone } });
    await rememberPerson("SUPERVISOR", supervisorName, supervisorPhone);
  }
  if (role === "DRIVER_COLLECTION") {
    await prisma.spareJobCard.update({ where: { id: card.id }, data: { timeOut: new Date() } });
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
        signerName: row.role === "DRIVER_HANDOVER" || row.role === "DRIVER_COLLECTION" ? card.driverName : row.role === "MECHANIC" ? (card.mechanicName || "Mechanic") : row.role === "SUPERVISOR" ? (card.supervisorName || "Supervisor") : user.name,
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
  if (!canCloseSpareJobCard(user)) throw new OfficeError("Only a Spares manager or admin can write the close inspection report", 403);
  const card = await loadCard(jobCardId);
  assertOpen(card);
  const inspectionReport = text(report);
  if (inspectionReport.length < 20) throw new OfficeError("Write the inspection report, at least 20 characters");
  if (form) {
    const { readTyreFitForm, tyreFitAnswerIssue, tyreIssueDraftIssue } = await import("@/lib/tyres");
    const answer = readTyreFitForm(form);
    const answerIssue = tyreFitAnswerIssue(answer.fitted, answer.count);
    if (answerIssue) throw new OfficeError(answerIssue);
    if (answer.fitted === "YES") {
      const draftIssue = tyreIssueDraftIssue(answer.drafts);
      if (draftIssue) throw new OfficeError(draftIssue);
      const { applyTyreFitmentDrafts } = await import("@/server/tyres");
      await applyTyreFitmentDrafts(user, { truckId: card.truckId, plate: card.plate, jobCardId: card.id, odometerKm: card.odometerKm, drafts: answer.drafts });
    }
  }
  await prisma.spareJobCard.update({ where: { id: card.id }, data: { inspectionReport } });
  await recordStep(user, card.id, "Inspection report");
  await audit(user, "UPDATE", card.id, `Saved inspection report on ${card.number}`);
}

async function saveJobCardTyreAnswer(user: Principal, card: { id: string; truckId: string; plate: string; odometerKm: number }, form: FormData) {
  const { readTyreFitForm, tyreFitAnswerIssue, tyreIssueDraftIssue } = await import("@/lib/tyres");
  const answer = readTyreFitForm(form);
  const answerIssue = tyreFitAnswerIssue(answer.fitted, answer.count);
  if (answerIssue) throw new OfficeError(answerIssue);
  if (answer.fitted !== "YES") return;
  const draftIssue = tyreIssueDraftIssue(answer.drafts);
  if (draftIssue) throw new OfficeError(draftIssue);
  const { applyTyreFitmentDrafts } = await import("@/server/tyres");
  await applyTyreFitmentDrafts(user, { truckId: card.truckId, plate: card.plate, jobCardId: card.id, odometerKm: card.odometerKm, drafts: answer.drafts });
}

export async function closeSpareJobCard(user: Principal, jobCardId: string, form?: FormData) {
  if (!canCloseSpareJobCard(user)) throw new OfficeError("Only a Spares manager or admin can close a job card", 403);
  const card = await loadCard(jobCardId);
  assertOpen(card);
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
  if (!card.timeOut) throw new OfficeError("Record driver collection before closing");
  const after = await prisma.spareJobPhoto.count({ where: { jobCardId: card.id, kind: "AFTER" } });
  if (!after) throw new OfficeError("Add after photos before closing");
  if (form) await saveJobCardTyreAnswer(user, card, form);
  if ((card.inspectionReport || "").trim().length < 20) throw new OfficeError("Write the inspection report before closing");
  await prisma.spareJobCard.update({
    where: { id: card.id },
    data: { status: "CLOSED", closedById: user.id, closedAt: new Date() },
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
