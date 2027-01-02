import { appUrl, sendMail } from "@/lib/mail";
import { isoDate, nairobiToday } from "@/lib/dates";
import {
  DEFAULT_DETENTION_EMAIL,
  DETENTION_EMAIL_KEY,
  buildDetentionDigest,
  detentionMailBody,
  detentionSlot,
  slotHasEir,
  type DigestSource,
} from "@/lib/detention-mail";
import { clientLabel } from "@/lib/office";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/server/queries";

const SLOT_KIND = "detention-digest";
const LOCK_KEY = 842164202;

export async function detentionAlertEmail(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: DETENTION_EMAIL_KEY } });
  const stored = row?.value && typeof row.value === "object" && "email" in row.value ? String((row.value as { email?: unknown }).email || "") : "";
  const email = stored.trim().toLowerCase();
  if (email.includes("@")) return email;
  await prisma.setting.upsert({
    where: { key: DETENTION_EMAIL_KEY },
    create: { key: DETENTION_EMAIL_KEY, value: { email: DEFAULT_DETENTION_EMAIL } },
    update: { value: { email: DEFAULT_DETENTION_EMAIL } },
  });
  return DEFAULT_DETENTION_EMAIL;
}

export async function saveDetentionAlertEmail(email: string) {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.includes(",")) throw new Error("Enter one email address");
  await prisma.setting.upsert({
    where: { key: DETENTION_EMAIL_KEY },
    create: { key: DETENTION_EMAIL_KEY, value: { email: clean } },
    update: { value: { email: clean } },
  });
  return clean;
}

async function digestSources(): Promise<DigestSource[]> {
  const bls = await prisma.billOfLading.findMany({
    where: { cargoType: "CONTAINERISED" },
    include: {
      containers: { include: { emptyReturn: true, trips: { where: { deletedAt: null }, include: { truck: true, driver: true }, orderBy: { loadingDate: "desc" } } } },
      doRecord: true,
      attachments: { where: { superseded: false } },
    },
  });
  return bls.flatMap((bl) => bl.containers.map((container) => {
    const trip = container.trips[0];
    return {
      id: container.id,
      number: container.number,
      size: container.size,
      client: clientLabel(bl.officeClient, bl.officeClientOther),
      blNumber: bl.blNumber,
      blId: bl.id,
      depot: container.emptyReturn?.depot || bl.doRecord?.guaranteeDepot || "",
      truck: trip?.truck?.registration || "",
      driver: trip?.driver?.name || "",
      loadingDate: isoDate(trip?.loadingDate),
      guaranteeExpiry: isoDate(bl.doRecord?.guaranteeExpiry),
      dateReturned: isoDate(container.emptyReturn?.dateReturned),
      confirmedBy: container.emptyReturn?.confirmedBy || null,
      dropConfirmed: Boolean(container.emptyReturn?.dropConfirmed),
      hasEir: slotHasEir(bl.attachments, container.id),
    };
  }));
}

export async function previewDetentionMail(now = new Date()) {
  const settings = await getSettings();
  const freeDays = settings.emptyDropDays > 0 ? settings.emptyDropDays : 7;
  const digest = buildDetentionDigest(await digestSources(), nairobiToday(now), freeDays, appUrl());
  return { ...digest, to: await detentionAlertEmail(), slot: detentionSlot(now), freeDays };
}

export async function runDetentionMail(now = new Date(), options: { dry?: boolean; force?: boolean } = {}) {
  const preview = await previewDetentionMail(now);
  if (options.dry) return { ...preview, ran: false, result: preview.send ? "would-send" : "nothing" };
  const slot = options.force ? detentionSlot(now) || "manual" : detentionSlot(now);
  if (!slot) return { ...preview, ran: false, result: "outside-window" };
  if (!preview.send) return { ...preview, ran: false, result: "nothing" };
  const dayKey = nairobiToday(now);
  if (!options.force) {
    const existing = await prisma.reminderSend.findUnique({ where: { kind_subjectKey_dayKey: { kind: SLOT_KIND, subjectKey: slot, dayKey } } });
    if (existing) return { ...preview, ran: false, result: "already-sent" };
  }
  const claimed = options.force ? true : await prisma.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS locked`;
    if (!lock[0]?.locked) return false;
    const existing = await tx.reminderSend.findUnique({ where: { kind_subjectKey_dayKey: { kind: SLOT_KIND, subjectKey: slot, dayKey } } });
    if (existing) return false;
    await tx.reminderSend.create({ data: { kind: SLOT_KIND, subjectKey: slot, dayKey } });
    return true;
  });
  if (!claimed) return { ...preview, ran: false, result: "already-sent" };
  const body = detentionMailBody(preview);
  const sent = await sendMail({ to: preview.to, subject: preview.subject, text: body.text, html: body.html, kind: "detention_alert" });
  await prisma.alertEmailLog.create({
    data: {
      recipient: preview.to,
      subject: preview.subject,
      containerCount: preview.detention.length,
      totalUsd: preview.totalUsd,
      result: sent.sent ? "sent" : "failed",
      detail: sent.sent ? `${slot} EAT` : "SMTP did not accept the message",
    },
  });
  return { ...preview, ran: true, result: sent.sent ? "sent" : "failed" };
}

export async function alertEmailLog() {
  return prisma.alertEmailLog.findMany({ orderBy: { at: "desc" }, take: 100 });
}
