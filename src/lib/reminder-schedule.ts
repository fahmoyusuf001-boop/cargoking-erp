export const REMINDER_INTERVAL_MS = 60 * 60 * 1000;
export const REMINDER_LOCK_KEY = 842164201;
export const REMINDER_LAST_RUN_KEY = "reminders:lastRun";

export function dueForSweep(lastRun: string | null | undefined, now: Date, intervalMs = REMINDER_INTERVAL_MS): boolean {
  if (!lastRun) return true;
  const then = new Date(lastRun).getTime();
  if (Number.isNaN(then)) return true;
  return now.getTime() - then >= intervalMs;
}
