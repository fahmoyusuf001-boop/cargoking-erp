import { prisma } from "@/lib/prisma";
import { daysBetween, isoDate, nairobiToday } from "@/lib/dates";
import { ownerAlertEmails, sendMail } from "@/lib/mail";
import { alertRecipients, clientAccessKey } from "@/lib/client-access";
import { fileFlags, threeHourKey } from "@/lib/file-flags";
import { earliestDate, etaAlert, expiryDue, freeDaysForTypes, normalizeContainerKind, reeferAlertDue, reeferPlugDays, storageClock, storageDue, storageWatchRole } from "@/lib/office";

type Hit = { kind: string; subjectKey: string; role: "UPDATES" | "DELIVERY" | "EMPTY" | "ACCOUNTANT"; clientKey: string; subject: string; text: string; dayKey?: string };

export async function runReminders(today = nairobiToday()): Promise<{ sent: number; skipped: number }> {
  const hits: Hit[] = [];
  const files = await prisma.billOfLading.findMany({
    where: {
      closedAt: null,
      OR: [{ gateInDate: { not: null } }, { dischargeDate: { not: null } }, { eta: { not: null } }, { vessel: { not: null } }, { containers: { some: { containerType: "REEFER" } } }],
    },
    include: { consignee: true, doRecord: true, containers: { include: { emptyReturn: true } }, payments: true, vesselChecks: { orderBy: { checkedAt: "desc" }, take: 1 } },
  });
  for (const bl of files) {
    const clientKey = clientAccessKey(bl.officeClient, bl.officeClientOther);
    const types = bl.containers.map((container) => container.containerType);
    const reefer = types.some((type) => normalizeContainerKind(type) === "REEFER");
    const plugging = bl.payments.find((row) => row.kind === "PLUGGING" && Number(row.amount) > 0);
    if (reefer && !plugging) {
      hits.push({
        kind: "plugging",
        subjectKey: bl.id,
        role: "ACCOUNTANT",
        clientKey,
        subject: `Plugging charge not recorded · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber} has a reefer and no plugging charge recorded yet.`,
      });
    }
    const latest = bl.vesselChecks[0];
    const sameVessel = !latest?.vessel || !latest?.voyage || ((latest.vessel || "").trim().toUpperCase() === (bl.vessel || "").trim().toUpperCase() && (latest.voyage || "").trim().toUpperCase() === (bl.voyage || "").trim().toUpperCase());
    const lag = fileFlags({
      today,
      fileEta: isoDate(bl.eta),
      portEta: sameVessel ? isoDate(latest?.portEta) : null,
      portStatus: sameVessel && latest && latest.status !== "CHECK_FAILED" && latest.status !== "NOT_FOUND" ? latest.status : null,
      dischargeDate: earliestDate(bl.containers.map((container) => isoDate(container.dischargeDate))),
    }).find((flag) => flag.id === "discharge-lag");
    if (lag) {
      hits.push({
        kind: "discharge-lag",
        subjectKey: bl.id,
        role: "UPDATES",
        clientKey,
        dayKey: threeHourKey(new Date()),
        subject: `Discharge not updated · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber}: ${lag.text}.`,
      });
    }
    const discharged = earliestDate(bl.containers.map((container) => isoDate(container.dischargeDate)));
    const etaHit = etaAlert(isoDate(bl.eta), discharged, today);
    if (etaHit) {
      const label = etaHit === "in-2-days" ? "ETA in 2 days" : etaHit === "today" ? "ETA today" : "ETA passed, not discharged";
      hits.push({
        kind: `eta-${etaHit}`,
        subjectKey: bl.id,
        role: "UPDATES",
        clientKey,
        subject: `${label} · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `${bl.consignee.name} BL ${bl.blNumber}: ${label}. ETA ${isoDate(bl.eta)}.`,
      });
    }
    const reeferDischarge = isoDate(bl.containers.find((container) => normalizeContainerKind(container.containerType) === "REEFER")?.dischargeDate) || discharged;
    const plugged = reeferPlugDays(reeferDischarge, today);
    const entryRegistered = bl.entryStatus === "REGISTERED";
    const issued = Boolean(bl.doRecord?.issued && bl.doRecord.doExpiry && bl.doRecord.guaranteeExpiry);
    const emptyOpen = bl.cargoType !== "LOOSE" && bl.containers.some((container) => !container.emptyReturn?.dropConfirmed);
    const role = storageWatchRole({ entryRegistered, issued, emptyStillOpen: emptyOpen });
    const gate = earliestDate(bl.containers.map((container) => isoDate(container.gatedInDate))) || isoDate(bl.gateInDate);
    if (role && reefer && reeferAlertDue(plugged)) {
      hits.push({
        kind: "reefer-plug",
        subjectKey: bl.id,
        role,
        clientKey,
        subject: `Reefer plugged ${plugged} day(s) · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `Plugged: ${plugged} days since ${reeferDischarge} on ${bl.consignee.name} BL ${bl.blNumber}.`,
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
        clientKey,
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
        clientKey,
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
        clientKey,
        subject: `DO expiry · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `DO for ${bl.consignee.name} BL ${bl.blNumber} expires on ${doExpiry}.`,
      });
    }
    if (guarantee && expiryDue(daysBetween(today, guarantee))) {
      hits.push({
        kind: "guarantee-expiry",
        subjectKey: bl.id,
        role: "DELIVERY",
        clientKey,
        subject: `Guarantee expiry · ${bl.consignee.name} BL ${bl.blNumber}`,
        text: `Guarantee for ${bl.consignee.name} BL ${bl.blNumber} expires on ${guarantee}.`,
      });
    }
  }
  let sent = 0;
  let skipped = 0;
  for (const hit of hits) {
    const already = await prisma.reminderSend.findUnique({
      where: { kind_subjectKey_dayKey: { kind: hit.kind, subjectKey: hit.subjectKey, dayKey: hit.dayKey || today } },
    });
    if (already) {
      skipped += 1;
      continue;
    }
    const users = await prisma.user.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, email: true, roles: { select: { role: { select: { key: true } } } } },
    });
    const assignments = await prisma.clientAssignment.findMany({ select: { userId: true, module: true, clientKey: true } });
    const owners = ownerAlertEmails();
    const routed = alertRecipients({
      role: hit.role,
      clientKey: hit.clientKey,
      people: users.map((user) => ({ id: user.id, email: user.email, roleKeys: user.roles.map((row) => row.role.key) })),
      assignments: assignments.flatMap((row) => (row.module === "UPDATES" || row.module === "DELIVERY" ? [{ userId: row.userId, module: row.module, clientKey: row.clientKey }] : [])),
    });
    const recipients = routed.length ? routed : owners.slice(0, 1);
    let delivered = false;
    for (const email of recipients) {
      const cc = owners.filter((owner) => owner !== email.toLowerCase());
      const result = await sendMail({ to: email, cc, kind: "reminder", subject: hit.subject, text: hit.text, html: `<p>${hit.text}</p>` });
      delivered = delivered || result.sent;
    }
    if (!delivered) continue;
    await prisma.reminderSend.create({ data: { kind: hit.kind, subjectKey: hit.subjectKey, dayKey: hit.dayKey || today } });
    sent += 1;
  }
  return { sent, skipped };
}
