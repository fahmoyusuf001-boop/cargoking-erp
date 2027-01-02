import { describe, expect, it } from "vitest";
import { asDate, clockTime, correctMisstoredNairobiClock, formatNairobiStamp, isoDate, monthRange, nairobiDateTimeLocal, nairobiToday } from "../src/lib/dates";
import { isDateOnlyStamp } from "../src/lib/do-performance";

describe("Nairobi time", () => {
  it("shows a UTC instant as the Nairobi clock", () => {
    expect(formatNairobiStamp("2026-12-11T17:19:00.000Z")).toBe("2026-12-11 20:19");
    expect(formatNairobiStamp("2026-12-11T21:30:00.000Z")).toBe("2026-12-12 00:30");
  });

  it("keeps a date-only value on that calendar day", () => {
    expect(isoDate("2026-12-11")).toBe("2026-12-11");
    expect(isoDate(new Date("2026-12-11T12:00:00.000Z"))).toBe("2026-12-11");
  });

  it("uses the Nairobi date when an instant falls after midnight there", () => {
    expect(isoDate(new Date("2026-12-11T21:30:00.000Z"))).toBe("2026-12-12");
    expect(nairobiToday(new Date("2026-12-11T21:30:00.000Z"))).toBe("2026-12-12");
  });

  it("saves a datetime-local value as Nairobi time", () => {
    expect(clockTime("2026-12-11T20:19")?.toISOString()).toBe("2026-12-11T17:19:00.000Z");
    expect(formatNairobiStamp(clockTime("2026-12-11T20:19"))).toBe("2026-12-11 20:19");
    expect(nairobiDateTimeLocal(new Date("2026-12-11T17:19:00.000Z"))).toBe("2026-12-11T20:19");
  });

  it("shows a dash for a bad or missing date instead of throwing", () => {
    expect(formatNairobiStamp(null)).toBe("—");
    expect(formatNairobiStamp("not-a-date")).toBe("—");
    expect(formatNairobiStamp(new Date("nope"))).toBe("—");
    expect(isDateOnlyStamp(new Date("nope"))).toBe(false);
    expect(isDateOnlyStamp(null)).toBe(false);
    expect(asDate("not-a-date")).toBeNull();
    expect(nairobiToday(new Date("nope"))).toBe("");
  });

  it("repairs a Nairobi clock that was stored as UTC when the audit proves it", () => {
    const summer = correctMisstoredNairobiClock(new Date("2026-12-11T20:25:00.000Z"), new Date("2026-12-11T17:26:14.726Z"));
    expect(summer?.toISOString()).toBe("2026-12-11T17:25:00.000Z");
    expect(formatNairobiStamp(summer)).toBe("2026-12-11 20:25");
    const earlier = correctMisstoredNairobiClock(new Date("2026-12-11T20:17:00.000Z"), new Date("2026-12-11T17:17:10.920Z"));
    expect(earlier?.toISOString()).toBe("2026-12-11T17:17:00.000Z");
    expect(formatNairobiStamp(earlier)).toBe("2026-12-11 20:17");
    expect(correctMisstoredNairobiClock(new Date("2026-12-11T17:25:00.000Z"), new Date("2026-12-11T17:25:30.000Z"))).toBeNull();
    expect(correctMisstoredNairobiClock(new Date("2026-12-11T17:28:43.157Z"), new Date("2026-12-11T17:28:43.161Z"))).toBeNull();
  });

  it("bounds a month on Nairobi midnights", () => {
    const range = monthRange("2026-12");
    expect(range.start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });
});
