import { writeAudit } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import {
  deliveryClock,
  inferActors,
  resolveRules,
  scoreDo,
  summarisePerformance,
  type DoStepKey,
  type StepRule,
} from "@/lib/do-performance";
import { POP_SLOT, clientLabel } from "@/lib/office";
import type { Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { officeAccessWhere } from "@/server/client-access";

const SETTING_KEY = "doPerformance";

type Named = { id: string; name: string };

function earliest(dates: (Date | null | undefined)[]): Date | null {
  let best: Date | null = null;
  for (const date of dates) {
    if (!date || Number.isNaN(date.getTime())) continue;
    if (!best || date.getTime() < best.getTime()) best = date;
  }
  return best;
}

export async function getDoPerformanceRules(): Promise<StepRule[]> {
  const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } });
  return resolveRules(row?.value);
}

export async function saveDoPerformanceRules(actorId: string, rules: StepRule[]) {
  const before = await getDoPerformanceRules();
  const value = { steps: rules };
  await prisma.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value },
    update: { value },
  });
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    entity: "DoPerformance",
    module: "DELIVERY",
    summary: "Updated D.O performance targets and owners",
    before,
    after: value,
  });
}

export async function stepActorsByBl(ids: string[]): Promise<Map<string, Partial<Record<DoStepKey, string>>>> {
  const out = new Map<string, Partial<Record<DoStepKey, string>>>();
  if (!ids.length) return out;
  const audits = await prisma.auditLog.findMany({
    where: { blId: { in: ids } },
    select: { blId: true, summary: true, user: { select: { name: true } } },
    orderBy: { at: "asc" },
  });
  const grouped = new Map<string, { summary: string; userName: string }[]>();
  for (const row of audits) {
    if (!row.blId) continue;
    const list = grouped.get(row.blId) || [];
    list.push({ summary: row.summary, userName: row.user?.name || "" });
    grouped.set(row.blId, list);
  }
  for (const [id, rows] of grouped) out.set(id, inferActors(rows));
  return out;
}

export async function loadDoPerformance(user: Principal, range: { from: string; to: string; client: string; label: string }) {
  const [access, rules, names] = await Promise.all([
    officeAccessWhere(user, "DELIVERY"),
    getDoPerformanceRules(),
    prisma.user.findMany({ select: { id: true, name: true } }),
  ]);
  const nameOf = new Map<string, string>(names.map((person: Named) => [person.id, person.name]));
  const rows = await prisma.billOfLading.findMany({
    where: { AND: [access, { doRecord: { is: { issued: true } } }] },
    include: { consignee: true, containers: true, payments: true, doRecord: true, attachments: true },
  });
  const actors = await stepActorsByBl(rows.map((row) => row.id));
  const scored = rows.map((bl) => {
    const payment = [...bl.payments].reverse().find((row) => row.kind === "DO") ?? null;
    const pops = bl.attachments.filter((file) => file.slotKey === POP_SLOT && !file.missingNote);
    const pop = pops.reduce<(typeof pops)[number] | null>((best, file) => (!best || file.uploadedAt < best.uploadedAt ? file : best), null);
    return scoreDo(deliveryClock({
      id: bl.id,
      blNumber: bl.blNumber,
      client: clientLabel(bl.officeClient, bl.officeClientOther),
      consignee: bl.consignee.name,
      issued: Boolean(bl.doRecord?.issued),
      receivedAt: bl.dateReceived,
      etaAt: bl.eta,
      dischargeAt: earliest(bl.containers.map((container) => container.dischargeDate)),
      gateAt: earliest(bl.containers.map((container) => container.gatedInDate)) || bl.gateInDate,
      popAt: pop?.uploadedAt ?? null,
      popBy: pop ? nameOf.get(pop.uploadedById) || "" : "",
      requestedAt: payment?.submittedAt ?? null,
      requestedBy: nameOf.get(payment?.submittedById || "") || "",
      approvedAt: payment?.status === "APPROVED" ? payment.reviewedAt : null,
      approvedBy: nameOf.get(payment?.reviewedById || "") || "",
      paidAt: bl.doRecord?.paid && bl.doRecord.paidAt ? bl.doRecord.paidAt : null,
      paidBy: bl.doRecord?.paidByName || "",
      lodgedAt: bl.doRecord?.lodged && bl.doRecord.lodgedAt ? bl.doRecord.lodgedAt : null,
      lodgedBy: bl.doRecord?.lodgedByName || "",
      telexAt: bl.doRecord?.telexConfirmed && bl.doRecord.telexAt ? bl.doRecord.telexAt : null,
      telexBy: bl.doRecord?.telexConfirmedBy || "",
      issuedAt: bl.doRecord?.issued && bl.doRecord.issuedAt ? bl.doRecord.issuedAt : null,
      issuedBy: bl.doRecord?.issuedByName || "",
      actors: actors.get(bl.id),
    }), rules);
  });
  const inPeriod = scored.filter((file) => {
    const issued = file.steps.find((step) => step.key === "issued" && step.at);
    const day = issued?.at ? isoDate(issued.at) : null;
    return Boolean(day && day >= range.from && day <= range.to);
  });
  const clients = [...new Set(inPeriod.map((file) => file.client).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const client = range.client.trim();
  const files = !client || client.toLowerCase() === "all"
    ? inPeriod
    : inPeriod.filter((file) => file.client.toUpperCase() === client.toUpperCase());
  return { rules, files, clients, summary: summarisePerformance(files, range.label, rules) };
}
