import { writeAudit } from "@/lib/audit";
import { nairobiToday } from "@/lib/dates";
import {
  daysSinceDo,
  displayBlNumber,
  fieldClearancePlace,
  fieldClientName,
  fieldConsigneeName,
  fieldLoadPack,
  missingPiece,
  queueBucket,
} from "@/lib/field-loading";
import { lookupGatePassWeightKg } from "@/lib/gate-pass-weight";
import { destinationLabel } from "@/lib/office";
import { specialCargoLabel } from "@/lib/transport-rates";
import { canReleaseOwnFleetReservation, canSeeOwnFleetLoads, isAdmin, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { appUrl, sendMail } from "@/lib/mail";
import {
  DEFAULT_OWN_FLEET_SETTINGS,
  OWN_FLEET_DIGEST_KIND,
  OWN_FLEET_DIGEST_SLOT,
  OWN_FLEET_SETTINGS_KEY,
  containerWeightKg,
  ownFleetEntryLabel,
  ownFleetPartyLabel,
  ownFleetStationBadge,
  containersNeedingStageMail,
  destinationRuleFor,
  ownFleetDigestDue,
  ownFleetDigestMail,
  ownFleetEntryPendingMail,
  ownFleetMailRecipients,
  ownFleetNoticeStage,
  ownFleetReadyMail,
  ownFleetStageLabel,
  parseOwnFleetSettings,
  normalizeDestinationRules,
  normalizeAllowedTruckOwners,
  alertEmailIssue,
  normalizeAlertEmail,
  sortOwnFleetMatches,
  weightFitsOwnFleetRule,
  type OwnFleetMatchRow,
  type OwnFleetNoticeStage,
  type OwnFleetSettings,
  type OwnFleetStage,
} from "@/lib/own-fleet-loads";
import { OfficeError } from "@/server/office-store";

const DIGEST_LOCK_KEY = 842164288;
const STAGE_LOCK_KEY = 842164289;

const registeredWhere = {
  entryStatus: "REGISTERED",
  AND: [{ officeEntryNumber: { not: null } }, { NOT: { officeEntryNumber: "" } }],
};

const boardWhere = {
  OR: [
    { gateInDate: { not: null } },
    { dischargeDate: { not: null } },
    { containers: { some: { OR: [{ gatedInDate: { not: null } }, { dischargeDate: { not: null } }] } } },
  ],
};

const queueWhere = {
  cargoType: "CONTAINERISED" as const,
  OR: [
    registeredWhere,
    { AND: [{ doRecord: { is: { issued: true } } }, boardWhere] },
  ],
};

export type OwnFleetBoard = {
  settings: OwnFleetSettings;
  rows: OwnFleetMatchRow[];
  unknownWeight: number;
};

function numWeight(value: { toString(): string } | number | null | undefined): number | null {
  return containerWeightKg(value == null ? null : Number(value.toString()));
}

export async function readOwnFleetSettings(): Promise<OwnFleetSettings> {
  const row = await prisma.setting.findUnique({ where: { key: OWN_FLEET_SETTINGS_KEY } });
  return parseOwnFleetSettings(row?.value ?? DEFAULT_OWN_FLEET_SETTINGS);
}

export async function saveOwnFleetSettings(actor: Principal, input: { destinations: unknown }): Promise<OwnFleetSettings> {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can change own-fleet load settings", 403);
  const destinations = normalizeDestinationRules(input.destinations);
  if (!destinations.length) throw new OfficeError("Enter at least one destination");
  for (const rule of destinations) {
    if (!rule.anyWeight && (rule.weightThresholdKg == null || rule.weightThresholdKg <= 0)) {
      throw new OfficeError(`Enter a weight threshold in kg for ${rule.name}, or tick Any weight`);
    }
  }
  const current = await readOwnFleetSettings();
  const value = { destinations, allowedTruckOwners: current.allowedTruckOwners };
  await prisma.setting.upsert({
    where: { key: OWN_FLEET_SETTINGS_KEY },
    create: { key: OWN_FLEET_SETTINGS_KEY, value },
    update: { value },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Setting",
    entityId: OWN_FLEET_SETTINGS_KEY,
    module: "ADMIN",
    summary: `Own-fleet loads: ${destinations.map((rule) => `${rule.name} ${rule.anyWeight ? "any weight" : `under ${rule.weightThresholdKg} kg`}`).join("; ")}. By ${actor.name}.`,
    after: value,
  });
  return value;
}

export async function saveOwnFleetTruckOwners(actor: Principal, input: unknown): Promise<OwnFleetSettings> {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can change own-fleet load settings", 403);
  const allowedTruckOwners = normalizeAllowedTruckOwners(input);
  if (!allowedTruckOwners.length) throw new OfficeError("Enter at least one allowed truck owner");
  const current = await readOwnFleetSettings();
  const value = { destinations: current.destinations, allowedTruckOwners };
  await prisma.setting.upsert({
    where: { key: OWN_FLEET_SETTINGS_KEY },
    create: { key: OWN_FLEET_SETTINGS_KEY, value },
    update: { value },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Setting",
    entityId: OWN_FLEET_SETTINGS_KEY,
    module: "ADMIN",
    summary: `Own-fleet reserved truck owners: ${allowedTruckOwners.join("; ")}. By ${actor.name}.`,
    after: value,
  });
  return value;
}

export async function setOwnFleetAllocator(actor: Principal, userId: string, enabled: boolean) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can assign Own-fleet allocator", 403);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new OfficeError("Account not found", 404);
  if (target.ownFleetAllocator === enabled) return;
  await prisma.user.update({ where: { id: userId }, data: { ownFleetAllocator: enabled } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: `${enabled ? "Granted" : "Removed"} Own-fleet allocator for ${target.email}. By ${actor.name}.`,
    before: { ownFleetAllocator: target.ownFleetAllocator },
    after: { ownFleetAllocator: enabled },
  });
}

export async function setOwnFleetAlertEmail(actor: Principal, userId: string, alertEmail: string) {
  if (!isAdmin(actor)) throw new OfficeError("Only an admin can set an extra alert email", 403);
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new OfficeError("Account not found", 404);
  const issue = alertEmailIssue(alertEmail);
  if (issue) throw new OfficeError(issue);
  const next = normalizeAlertEmail(alertEmail);
  if ((target.alertEmail || null) === next) return;
  await prisma.user.update({ where: { id: userId }, data: { alertEmail: next } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "User",
    entityId: userId,
    module: "ADMIN",
    summary: next
      ? `Set extra alert email for ${target.email} to ${next}. By ${actor.name}.`
      : `Cleared extra alert email for ${target.email}. By ${actor.name}.`,
    before: { alertEmail: target.alertEmail },
    after: { alertEmail: next },
  });
}

function containerStage(input: {
  bucket: ReturnType<typeof queueBucket>;
  containerNumber: string;
  packs: ReturnType<typeof fieldLoadPack>[];
}): OwnFleetStage | "delivered" | "out" {
  const key = input.containerNumber.replace(/\s+/g, "").toUpperCase();
  for (const pack of input.packs) {
    const planned = pack.legacy || pack.containers.some((number) => number.replace(/\s+/g, "").toUpperCase() === key);
    if (!planned) continue;
    const gated = pack.legacy ? pack.gatedOut : pack.gatedContainers.some((number) => number.replace(/\s+/g, "").toUpperCase() === key);
    return gated ? "delivered" : "gateout";
  }
  if (input.bucket === "awaiting") return "awaiting";
  if (input.bucket === "pending") return "pending";
  return "out";
}

export async function listOwnFleetLoads(now = new Date()): Promise<OwnFleetBoard> {
  const settings = await readOwnFleetSettings();
  const today = nairobiToday(now);
  const rows = await prisma.billOfLading.findMany({
    where: queueWhere,
    include: {
      client: { select: { name: true } },
      consignee: { select: { name: true } },
      containers: {
        select: {
          id: true,
          number: true,
          weightKg: true,
          transportType: true,
          containerType: true,
          dg: true,
          gatedInDate: true,
          dischargeDate: true,
          ownFleetReservation: { include: { reservedBy: { select: { id: true, name: true } } } },
        },
        orderBy: { number: "asc" },
      },
      doRecord: { select: { issued: true, issuedAt: true } },
      fieldLoadings: { select: { gateOutAt: true, lines: { select: { containerNumber: true, gateOutAt: true } } } },
    },
  });

  const matches: OwnFleetMatchRow[] = [];
  let unknownWeight = 0;
  for (const bl of rows) {
    const rule = destinationRuleFor(bl.finalDestinationTown, settings.destinations);
    if (!rule) continue;
    const facts = {
      entryStatus: bl.entryStatus,
      officeEntryNumber: bl.officeEntryNumber,
      issued: bl.doRecord?.issued,
      gateInDate: bl.gateInDate,
      dischargeDate: bl.dischargeDate,
      containers: bl.containers,
    };
    const bucket = queueBucket({ ...facts, loaded: false });
    if (bucket === "out") continue;
    const packs = bl.fieldLoadings.map((loading) => fieldLoadPack(loading));
    const missing = missingPiece(facts);
    const place = fieldClearancePlace(bl);
    const station = place.label;
    const stationKey = place.key;
    const stationBadge = ownFleetStationBadge(place);
    const client = fieldClientName({ officeClient: bl.officeClient, officeClientOther: bl.officeClientOther, clientName: bl.client.name, consigneeName: bl.consignee.name });
    const consignee = fieldConsigneeName(bl.consignee.name);
    const partyLabel = ownFleetPartyLabel(consignee === "—" ? "" : consignee, client);
    const entryLabel = ownFleetEntryLabel(bl.officeEntryNumber, bl.entryRegisteredAt);
    const days = daysSinceDo(bl.doRecord?.issuedAt, today);
    for (const container of bl.containers) {
      const stage = containerStage({ bucket, containerNumber: container.number, packs });
      if (stage !== "awaiting" && stage !== "pending" && stage !== "gateout") continue;
      const weightKg = lookupGatePassWeightKg({
        containerNumber: container.number,
        containers: bl.containers,
        cargoType: bl.cargoType,
      }) ?? numWeight(container.weightKg);
      if (!rule.anyWeight && weightKg == null) {
        unknownWeight += 1;
        continue;
      }
      if (!weightFitsOwnFleetRule(weightKg, rule)) continue;
      const reservation = container.ownFleetReservation;
      matches.push({
        containerId: container.id,
        containerNumber: container.number,
        specialTag: specialCargoLabel({ transportType: container.transportType, containerType: container.containerType, dg: container.dg }),
        blId: bl.id,
        blNumber: displayBlNumber(bl.blNumber),
        client,
        consignee,
        partyLabel,
        entryLabel,
        weightKg,
        destination: destinationLabel(bl.finalDestinationTown),
        stage,
        stageLabel: ownFleetStageLabel(stage, missing),
        missing,
        noticeStage: ownFleetNoticeStage(stage, missing),
        station,
        stationKey,
        stationBadge,
        daysSinceDo: days,
        reservedByName: reservation?.reservedBy.name ?? null,
        reservedAt: reservation?.reservedAt ?? null,
        reservedById: reservation?.reservedBy.id ?? null,
      });
    }
  }
  return { settings, rows: sortOwnFleetMatches(matches), unknownWeight };
}

export async function reserveOwnFleetLoad(actor: Principal, containerId: string) {
  if (!canSeeOwnFleetLoads(actor)) throw new OfficeError("Own-fleet allocator access is required", 403);
  const board = await listOwnFleetLoads();
  const row = board.rows.find((item) => item.containerId === containerId);
  if (!row) throw new OfficeError("That container is not on the light-load list", 404);
  if (row.reservedById && row.reservedById !== actor.id) {
    throw new OfficeError(`Already reserved by ${row.reservedByName || "another allocator"}`);
  }
  if (row.reservedById === actor.id) return row;
  await prisma.ownFleetReservation.create({
    data: { containerId, reservedById: actor.id },
  });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Container",
    entityId: containerId,
    module: "TRANSPORT",
    summary: `Reserved ${row.containerNumber} for a CK truck. By ${actor.name}.`,
    after: { reservedById: actor.id },
  });
  return row;
}

export async function releaseOwnFleetLoad(actor: Principal, containerId: string) {
  const existing = await prisma.ownFleetReservation.findUnique({
    where: { containerId },
    include: { reservedBy: { select: { id: true, name: true } }, container: { select: { number: true } } },
  });
  if (!existing) throw new OfficeError("That container is not reserved", 404);
  if (!canReleaseOwnFleetReservation(actor, existing.reservedById)) {
    throw new OfficeError("Only the allocator who reserved this load, or an admin, can release it", 403);
  }
  await prisma.ownFleetReservation.delete({ where: { containerId } });
  await writeAudit({
    userId: actor.id,
    action: "UPDATE",
    entity: "Container",
    entityId: containerId,
    module: "TRANSPORT",
    summary: `Released the CK truck reservation on ${existing.container.number}. By ${actor.name}.`,
    before: { reservedById: existing.reservedById },
  });
}

async function flaggedRecipients(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { ownFleetAllocator: true, active: true, deletedAt: null },
    select: { email: true, alertEmail: true, ownFleetAllocator: true, active: true, deletedAt: true },
  });
  return ownFleetMailRecipients(users);
}

async function sendToAllocators(input: { subject: string; text: string; html: string; kind: string }): Promise<{ sent: number; skipped: number }> {
  const recipients = await flaggedRecipients();
  if (!recipients.length) return { sent: 0, skipped: 1 };
  let sent = 0;
  for (const to of recipients) {
    const result = await sendMail({ to, subject: input.subject, text: input.text, html: input.html, kind: input.kind });
    if (result.sent) sent += 1;
  }
  return { sent, skipped: recipients.length - sent };
}

async function sendStageMails(stage: OwnFleetNoticeStage): Promise<{ checked: number; mailed: number; sent: number }> {
  const board = await listOwnFleetLoads();
  const rows = board.rows.filter((row) => row.noticeStage === stage);
  const existing = rows.length
    ? await prisma.ownFleetStageNotice.findMany({
      where: { stage, containerId: { in: rows.map((row) => row.containerId) } },
      select: { containerId: true },
    })
    : [];
  const needed = containersNeedingStageMail(rows.map((row) => row.containerId), existing.map((row) => row.containerId));
  let mailed = 0;
  let sent = 0;
  const root = appUrl();
  for (const containerId of needed) {
    const row = rows.find((item) => item.containerId === containerId);
    if (!row) continue;
    try {
      await prisma.ownFleetStageNotice.create({ data: { containerId, stage } });
    } catch {
      continue;
    }
    const mail = stage === "ready" ? ownFleetReadyMail(row, root) : ownFleetEntryPendingMail(row, root);
    const result = await sendToAllocators({ ...mail, kind: stage === "ready" ? "own_fleet_ready" : "own_fleet_entry" });
    if (result.sent > 0) {
      mailed += 1;
      sent += result.sent;
    } else {
      await prisma.ownFleetStageNotice.deleteMany({ where: { containerId, stage } }).catch(() => undefined);
    }
  }
  return { checked: rows.length, mailed, sent };
}

export async function sendOwnFleetStageMails(): Promise<{ entry: { checked: number; mailed: number; sent: number }; ready: { checked: number; mailed: number; sent: number } }> {
  const claimed = await prisma.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${STAGE_LOCK_KEY}) AS locked`;
    return Boolean(lock[0]?.locked);
  });
  if (!claimed) return { entry: { checked: 0, mailed: 0, sent: 0 }, ready: { checked: 0, mailed: 0, sent: 0 } };
  const entry = await sendStageMails("entry_pending");
  const ready = await sendStageMails("ready");
  return { entry, ready };
}

export async function sendOwnFleetReadyMails(): Promise<{ checked: number; mailed: number; sent: number }> {
  const result = await sendOwnFleetStageMails();
  return result.ready;
}

export async function sendOwnFleetDigest(now = new Date(), options: { force?: boolean } = {}): Promise<{ ran: boolean; result: string; count: number; sent: number }> {
  const today = nairobiToday(now);
  const last = await prisma.reminderSend.findUnique({
    where: { kind_subjectKey_dayKey: { kind: OWN_FLEET_DIGEST_KIND, subjectKey: OWN_FLEET_DIGEST_SLOT, dayKey: today } },
  });
  if (!options.force && !ownFleetDigestDue(now, last ? today : null)) {
    return { ran: false, result: last ? "already-sent" : "outside-window", count: 0, sent: 0 };
  }
  if (!options.force && last) return { ran: false, result: "already-sent", count: 0, sent: 0 };
  const claimed = options.force ? true : await prisma.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${DIGEST_LOCK_KEY}) AS locked`;
    if (!lock[0]?.locked) return false;
    const existing = await tx.reminderSend.findUnique({
      where: { kind_subjectKey_dayKey: { kind: OWN_FLEET_DIGEST_KIND, subjectKey: OWN_FLEET_DIGEST_SLOT, dayKey: today } },
    });
    if (existing) return false;
    await tx.reminderSend.create({ data: { kind: OWN_FLEET_DIGEST_KIND, subjectKey: OWN_FLEET_DIGEST_SLOT, dayKey: today } });
    return true;
  });
  if (!claimed) return { ran: false, result: "already-sent", count: 0, sent: 0 };
  try {
    const board = await listOwnFleetLoads(now);
    const mail = ownFleetDigestMail(board.rows, today, appUrl(), board.unknownWeight);
    const result = await sendToAllocators({ ...mail, kind: "own_fleet_digest" });
    if (!result.sent && !options.force) {
      await prisma.reminderSend.deleteMany({
        where: { kind: OWN_FLEET_DIGEST_KIND, subjectKey: OWN_FLEET_DIGEST_SLOT, dayKey: today },
      }).catch(() => undefined);
    }
    return { ran: true, result: result.sent ? "sent" : "no-recipient-or-smtp", count: board.rows.length, sent: result.sent };
  } catch (error) {
    if (!options.force) {
      await prisma.reminderSend.deleteMany({
        where: { kind: OWN_FLEET_DIGEST_KIND, subjectKey: OWN_FLEET_DIGEST_SLOT, dayKey: today },
      }).catch(() => undefined);
    }
    throw error;
  }
}

export async function runOwnFleetJobs(now = new Date()): Promise<{
  entry: { checked: number; mailed: number; sent: number };
  ready: { checked: number; mailed: number; sent: number };
  digest: Awaited<ReturnType<typeof sendOwnFleetDigest>>;
}> {
  const stage = await sendOwnFleetStageMails();
  const digest = await sendOwnFleetDigest(now);
  return { ...stage, digest };
}
