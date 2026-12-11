import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/reminders", () => ({
  runReminders: vi.fn(async () => ({ sent: 2, skipped: 1 })),
}));

import { GET } from "../src/app/api/cron/reminders/route";
import { dueForSweep, REMINDER_INTERVAL_MS } from "../src/lib/reminder-schedule";
import { runReminders } from "@/server/reminders";

describe("reminder schedule", () => {
  beforeEach(() => {
    delete process.env.CRON_SECRET;
    vi.mocked(runReminders).mockClear();
  });

  it("runs again only after an hour, including across a restart", () => {
    const now = new Date("2026-12-10T09:00:00.000Z");
    expect(dueForSweep(null, now)).toBe(true);
    expect(dueForSweep("not-a-date", now)).toBe(true);
    expect(dueForSweep(new Date(now.getTime() - 10 * 60 * 1000).toISOString(), now)).toBe(false);
    expect(dueForSweep(new Date(now.getTime() - REMINDER_INTERVAL_MS).toISOString(), now)).toBe(true);
  });

  it("disables the manual endpoint when CRON_SECRET is unset", async () => {
    const response = await GET(new Request("http://localhost/api/cron/reminders"));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "disabled" });
    expect(runReminders).not.toHaveBeenCalled();
  });

  it("accepts the manual endpoint only with the bearer secret", async () => {
    process.env.CRON_SECRET = "hour-secret";
    const denied = await GET(new Request("http://localhost/api/cron/reminders"));
    expect(denied.status).toBe(401);
    const ok = await GET(new Request("http://localhost/api/cron/reminders", { headers: { authorization: "Bearer hour-secret" } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, sent: 2, skipped: 1 });
    expect(runReminders).toHaveBeenCalledTimes(1);
  });
});
