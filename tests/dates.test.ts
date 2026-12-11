import { describe, expect, it } from "vitest";
import { clockTime, formatNairobiStamp, isoDate, monthRange, nairobiDateTimeLocal, nairobiToday } from "../src/lib/dates";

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
    expect(nairobiDateTimeLocal(new Date("2026-12-11T17:19:00.000Z"))).toBe("2026-12-11T20:19");
  });

  it("bounds a month on Nairobi midnights", () => {
    const range = monthRange("2026-12");
    expect(range.start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-12-31T21:00:00.000Z");
  });
});
