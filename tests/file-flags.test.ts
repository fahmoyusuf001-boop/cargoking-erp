import { describe, expect, it } from "vitest";
import { fileFlags, flagsBlockSave, savedWithFlagNote, threeHourKey } from "../src/lib/file-flags";

describe("soft file flags", () => {
  it("flags a port ETA that differs by a day and clears when the dates agree", () => {
    const mismatch = fileFlags({ today: "2026-12-10", fileEta: "2026-12-10", portEta: "2026-12-11" });
    expect(mismatch.find((flag) => flag.id === "eta-mismatch")?.text).toBe("Port says 11/12, file says 10/12");
    expect(fileFlags({ today: "2026-12-10", fileEta: "2026-12-10", portEta: "2026-12-10" })).toEqual([]);
    expect(flagsBlockSave()).toBe(false);
  });

  it("flags a berthed, discharging or sailed vessel that is still awaiting discharge", () => {
    expect(fileFlags({ today: "2026-12-10", portStatus: "DISCHARGING" }).find((flag) => flag.id === "discharge-lag")).toMatchObject({ tone: "red" });
    expect(fileFlags({ today: "2026-12-10", portStatus: "SAILED" }).some((flag) => flag.id === "discharge-lag")).toBe(true);
    expect(fileFlags({ today: "2026-12-10", portStatus: "BERTHED" }).some((flag) => flag.id === "discharge-lag")).toBe(true);
    expect(fileFlags({ today: "2026-12-10", portStatus: "DISCHARGING", dischargeDate: "2026-12-10" }).some((flag) => flag.id === "discharge-lag")).toBe(false);
    expect(fileFlags({ today: "2026-12-10", portStatus: "EXPECTED" }).some((flag) => flag.id === "discharge-lag")).toBe(false);
  });

  it("warns on gate-in and discharge dates without blocking a save", () => {
    const flags = fileFlags({
      today: "2026-12-10",
      fileEta: "2026-12-10",
      dischargeDate: "2026-12-05",
      gateInDates: ["2026-12-12", "2026-12-04"],
    });
    expect(flags.map((flag) => flag.id)).toEqual(["gate-future", "gate-before-arrival", "gate-before-discharge", "discharge-before-eta"]);
    expect(flags.every((flag) => flag.tone === "amber")).toBe(true);
    expect(fileFlags({ today: "2026-12-10", fileEta: "2026-12-10", dischargeDate: "2026-12-07", gateInDates: ["2026-12-10"] })).toEqual([]);
    expect(savedWithFlagNote(flags)).toMatch(/^saved with flag: /);
    expect(flagsBlockSave()).toBe(false);
  });

  it("groups the discharge alert into a three-hour window", () => {
    expect(threeHourKey(new Date("2026-12-10T02:40:00.000Z"))).toBe(threeHourKey(new Date("2026-12-10T00:05:00.000Z")));
    expect(threeHourKey(new Date("2026-12-10T03:00:00.000Z"))).not.toBe(threeHourKey(new Date("2026-12-10T02:00:00.000Z")));
  });
});
