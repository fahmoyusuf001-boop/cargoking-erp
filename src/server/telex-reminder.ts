import { nairobiToday } from "@/lib/dates";
import { sendMail, smtpConfig } from "@/lib/mail";
import { clientLabel, telexDaysPending, telexReminderOpen } from "@/lib/office";
import { prisma } from "@/lib/prisma";

const KIND = "telex-pending";
const LOCK_KEY = 842164203;

/** Once a day, from 09:00 Nairobi, tell each follow-up person which files are still telex No. */
export async function ensureTelexReminders(now = new Date()): Promise<{ ran: boolean; people: number }> {
  if (!telexReminderOpen(now)) return { ran: false, people: 0 };
  const dayKey = nairobiToday(now);
  const rows = await prisma.doRecord.findMany({
    where: { telexConfirmed: false, telexFollowUpId: { not: null } },
    include: { bl: true, telexFollowUp: { select: { id: true, name: true, email: true } } },
  });
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!row.telexFollowUpId) continue;
    const list = grouped.get(row.telexFollowUpId) ?? [];
    list.push(row);
    grouped.set(row.telexFollowUpId, list);
  }
  let people = 0;
  for (const [userId, files] of grouped) {
    const claimed = await prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS locked`;
      if (!lock[0]?.locked) return false;
      const existing = await tx.reminderSend.findUnique({ where: { kind_subjectKey_dayKey: { kind: KIND, subjectKey: userId, dayKey } } });
      if (existing) return false;
      await tx.reminderSend.create({ data: { kind: KIND, subjectKey: userId, dayKey } });
      return true;
    }).catch(() => false);
    if (!claimed) continue;
    people += 1;
    const lines: string[] = [];
    for (const file of files) {
      const days = telexDaysPending(file.telexNoAt, dayKey);
      const message = `${file.bl.blNumber}: asked ${file.telexAskedWho || "—"}, ${days} days pending`;
      lines.push(`${file.bl.blNumber} (${clientLabel(file.bl.officeClient, file.bl.officeClientOther) || "—"}) asked ${file.telexAskedWho || "—"}, ${days} day${days === 1 ? "" : "s"}`);
      const open = await prisma.officeAlert.findFirst({ where: { kind: "TELEX_PENDING", blId: file.blId, userId, status: "OPEN" } });
      if (!open) await prisma.officeAlert.create({ data: { module: "DELIVERY", kind: "TELEX_PENDING", blId: file.blId, userId, message, status: "OPEN" } });
      else if (open.message !== message) await prisma.officeAlert.update({ where: { id: open.id }, data: { message } });
    }
    const person = files[0]?.telexFollowUp;
    if (person?.email && smtpConfig()) {
      await sendMail({
        to: person.email,
        subject: `Telex pending: ${files.length} file${files.length === 1 ? "" : "s"}`,
        text: lines.join("\n"),
        html: `<p>${lines.join("<br>")}</p>`,
        kind: "telex_pending",
      }).catch(() => undefined);
    }
  }
  return { ran: true, people };
}
