import { prisma } from "@/lib/prisma";
import { REMINDER_INTERVAL_MS, REMINDER_LAST_RUN_KEY, REMINDER_LOCK_KEY, dueForSweep } from "@/lib/reminder-schedule";
import { runReminders } from "@/server/reminders";
import { checkOpenVessels } from "@/server/vessel-check";
import { logDatabaseSize } from "@/server/stored-files";
import { runDetentionMail } from "@/server/detention-mail";
import { ensureTelexReminders } from "@/server/telex-reminder";
import { runMonthlyReports } from "@/server/monthly-reports";
import { runEmptyReturnJobs } from "@/server/transport-store";
import { ensureFuelCompanies } from "@/server/fuel-store";
import { runOwnFleetJobs } from "@/server/own-fleet-loads";

const globalState = globalThis as { __ckReminderTimer?: boolean };

function lastRunAt(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("at" in value)) return null;
  const at = (value as { at?: unknown }).at;
  return typeof at === "string" ? at : null;
}

/** Claim this hour with a transaction lock, then send. A restart inside the hour does not send again. */
export async function runScheduledReminders(now = new Date()): Promise<{ ran: boolean; sent: number; skipped: number }> {
  const claimed = await prisma.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${REMINDER_LOCK_KEY}) AS locked`;
    if (!lock[0]?.locked) return false;
    const row = await tx.setting.findUnique({ where: { key: REMINDER_LAST_RUN_KEY } });
    if (!dueForSweep(lastRunAt(row?.value), now)) return false;
    await tx.setting.upsert({
      where: { key: REMINDER_LAST_RUN_KEY },
      create: { key: REMINDER_LAST_RUN_KEY, value: { at: now.toISOString() } },
      update: { value: { at: now.toISOString() } },
    });
    return true;
  });
  if (!claimed) return { ran: false, sent: 0, skipped: 0 };
  try {
    const result = await runReminders();
    await checkOpenVessels().catch((error) => {
      console.warn("Vessel check failed.", error instanceof Error ? error.message : error);
    });
    await logDatabaseSize().catch((error) => {
      console.warn("Database size check failed.", error instanceof Error ? error.message : error);
    });
    return { ran: true, ...result };
  } catch (error) {
    await prisma.setting.update({
      where: { key: REMINDER_LAST_RUN_KEY },
      data: { value: { at: new Date(0).toISOString() } },
    }).catch(() => undefined);
    throw error;
  }
}

export function startReminderScheduler() {
  if (globalState.__ckReminderTimer) return;
  globalState.__ckReminderTimer = true;
  const tick = () => {
    runScheduledReminders().catch((error) => {
      console.warn("Reminder sweep failed.", error instanceof Error ? error.message : error);
    });
  };
  const boot = setTimeout(() => {
    tick();
    runEmptyReturnJobs().catch((error) => {
      console.warn("Empty-return alert sync failed.", error instanceof Error ? error.message : error);
    });
    ensureFuelCompanies().catch((error) => {
      console.warn("Fuel company seed failed.", error instanceof Error ? error.message : error);
    });
  }, 15_000);
  const timer = setInterval(tick, REMINDER_INTERVAL_MS);
  const detention = setInterval(() => {
    runEmptyReturnJobs().catch((error) => {
      console.warn("Empty-return alert sync failed.", error instanceof Error ? error.message : error);
    });
    runDetentionMail().catch((error) => {
      console.warn("Detention alert failed.", error instanceof Error ? error.message : error);
    });
    // Telex mail stays on this timer. A Delivery Order page load must not wait for SMTP.
    ensureTelexReminders().catch((error) => {
      console.warn("Telex reminder failed.", error instanceof Error ? error.message : error);
    });
    runMonthlyReports().catch((error) => {
      console.warn("Monthly report failed.", error instanceof Error ? error.message : error);
    });
    runOwnFleetJobs().catch((error) => {
      console.warn("Own-fleet load mail failed.", error instanceof Error ? error.message : error);
    });
  }, 5 * 60 * 1000);
  boot.unref?.();
  timer.unref?.();
  detention.unref?.();
}
