import { prisma } from "@/lib/prisma";
import { daysBetween, isoDate, nairobiToday } from "@/lib/dates";
import { ownerAlertEmails, sendMail } from "@/lib/mail";
import { earliestDate, etaAlert, expiryDue, freeDaysForTypes, normalizeContainerKind, reeferAlertDue, reeferPlugDays, storageClock, storageDue, storageWatchRole } from "@/lib/office";

type Hit = { kind: string; subjectKey: string; role: "UPDATES" | "DELIVERY" | "EMPTY" | "ACCOUNTANT"; subject: string; text: string };

export async function runReminders(today = nairobiToday()): Promise<{ sent: number; skipped: number }> {
  const hits: Hit[] = [];
  const files = await prisma.billOfLading.findMany({
    where: {
      closedAt: null,
      OR: [{ gateInDate: { not: null } }, { dischargeDate: { not: null } }, { eta: { not: null } }, { containers: { some: { containerType: "REEFER" } } }],
    },
    include: { consignee: true, doRecord: true, containers: { include: { emptyReturn: true } }, payments: true },
  });
  for (const bl of files) {
    const types = bl.containers.map((container) => container.containerType);
    const reefer = types.some((type) => normalizeContainerKind(type) === "REEFER");
    const plugging = bl.payments.find((row) => row.kind === "PLUGGING" && Number(row.amount) > 0);
    if (reefer && !plugging) {
      hits.push({
        kind: "plugging",
        subjectKey: bl.id,
        role: "ACCOUNTANT",
        subject: `Plugging charge not recorded · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber} has a reefer and no plugging charge recorded yet.`,
      });
    }
    const etaHit = etaAlert(isoDate(bl.eta), isoDate(bl.dischargeDate), today);
    if (etaHit) {
      const label = etaHit === "in-2-days" ? "ETA in 2 days" : etaHit === "today" ? "ETA today" : "ETA passed, not discharged";
      hits.push({
        kind: `eta-${etaHit}`,
        subjectKey: bl.id,
        role: "UPDATES",
        subject: `${label} · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber}: ${label}. ETA ${isoDate(bl.eta)}.`,
      });
    }
    const reeferDischarge = bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate || bl.dischargeDate;
    const plugged = reeferPlugDays(isoDate(reeferDischarge), today);
    const entryRegistered = bl.entryStatus === "REGISTERED";
    const issued = Boolean(bl.doRecord?.issued && bl.doRecord.doExpiry && bl.doRecord.guaranteeExpiry);
    const emptyOpen = bl.cargoType !== "LOOSE" && bl.containers.some((container) => !container.emptyReturn?.dropConfirmed);
    const role = storageWatchRole({ entryRegistered, issued, emptyStillOpen: emptyOpen });
    const gate = earliestDate(bl.containers.map((container) => isoDate(container.gatedInDate))) || (bl.cargoType === "LOOSE" ? isoDate(bl.gateInDate) : null);
    if (role && reefer && reeferAlertDue(plugged)) {
      hits.push({
        kind: "reefer-plug",
        subjectKey: bl.id,
        role,
        subject: `Reefer plugged ${plugged} day(s) · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `Plugged: ${plugged} days since ${isoDate(reeferDischarge)} on ${bl.consignee.name} BL ${bl.blNumber}.`,
      });
    }
    if (!gate) continue;
    const clock = storageClock(gate, today, freeDaysForTypes(types, bl.dangerousCargo));
    if (role && storageDue(clock.daysLeft)) {
      const label = clock.daysLeft < 0 ? `${Math.abs(clock.daysLeft)} day(s) overdue` : clock.daysLeft === 0 ? "last free day" : `${clock.daysLeft} day(s) left`;
      hits.push({
        kind: "storage",
        subjectKey: bl.id,
        role,
        subject: `Storage ${label} · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber} has ${label} on storage. Free days: ${freeDaysForTypes(types, bl.dangerousCargo)} from gate in ${gate}.`,
      });
    }
    for (const container of bl.containers) {
      const deadline = isoDate(container.emptyReturn?.deadline) || isoDate(bl.doRecord?.guaranteeExpiry);
      if (!deadline || container.emptyReturn?.dropConfirmed || bl.cargoType === "LOOSE") continue;
      const left = daysBetween(today, deadline);
      if (!storageDue(left)) continue;
      const label = left < 0 ? `${Math.abs(left)} day(s) overdue` : left === 0 ? "due today" : `${left} day(s) left`;
      hits.push({
        kind: "empty",
        subjectKey: container.id,
        role: "EMPTY",
        subject: `Empty return ${label} · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${container.number} on ${bl.consignee.name} BL ${bl.blNumber} should be dropped by ${deadline} (${label}).`,
      });
    }
    const doExpiry = isoDate(bl.doRecord?.doExpiry);
    const guarantee = isoDate(bl.doRecord?.guaranteeExpiry);
    if (doExpiry && expiryDue(daysBetween(today, doExpiry))) {
      hits.push({
        kind: "do-expiry",
        subjectKey: bl.id,
        role: "DELIVERY",
        subject: `DO expiry · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `DO for ${bl.consignee.name} BL ${bl.blNumber} expires on ${doExpiry}.`,
      });
    }
    if (guarantee && expiryDue(daysBetween(today, guarantee))) {
      hits.push({
        kind: "guarantee-expiry",
        subjectKey: bl.id,
        role: "DELIVERY",
        subject: `Guarantee expiry · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `Guarantee for ${bl.consignee.name} BL ${bl.blNumber} expires on ${guarantee}.`,
      });
    }
  }
  let sent = 0;
  let skipped = 0;
  for (const hit of hits) {
    const already = await prisma.reminderSend.findUnique({
      where: { kind_subjectKey_dayKey: { kind: hit.kind, subjectKey: hit.subjectKey, dayKey: today } },
    });
    if (already) {
      skipped += 1;
      continue;
    }
    const users = await prisma.user.findMany({
      where: { active: true, deletedAt: null, roles: { some: { role: { key: hit.role } } } },
      select: { email: true },
    });
    const owners = ownerAlertEmails();
    const recipients = users.length ? users.map((user) => user.email) : owners.slice(0, 1);
    let delivered = false;
    for (const email of recipients) {
      const cc = owners.filter((owner) => owner !== email.toLowerCase());
      const result = await sendMail({ to: email, cc, kind: "reminder", subject: hit.subject, text: hit.text, html: `<p>${hit.text}</p>` });
      delivered = delivered || result.sent;
    }
    if (!delivered) continue;
    await prisma.reminderSend.create({ data: { kind: hit.kind, subjectKey: hit.subjectKey, dayKey: today } });
    sent += 1;
  }
  return { sent, skipped };
}
