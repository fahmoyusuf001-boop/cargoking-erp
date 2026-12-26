import { describe, expect, it } from "vitest";
import {
  blDischargeDate,
  containerTripStatus,
  dischargedAfterCutoff,
  notRecordedContainers,
  unrecordedBl,
  unrecordedMatches,
} from "../src/lib/unrecorded-trips";

const containers = [
  { id: "c1", number: "MSKU1234567", size: "20FT" },
  { id: "c2", number: "MSKU 7654321", size: "20FT" },
];

describe("unrecorded trips", () => {
  it("drops a single-container BL as soon as that container has a trip", () => {
    const open = unrecordedBl({
      id: "bl1",
      blNumber: "BL1",
      client: "KAISH",
      consignee: "SENSIKI",
      dischargeDate: "2026-12-16",
      containers: [containers[0]],
      trips: [],
    });
    expect(open?.balance).toBe(1);
    expect(open?.consignee).toBe("SENSIKI");
    expect(open?.blNumber).toBe("BL1");
    expect(containerTripStatus(false)).toBe("Not recorded");
    expect(notRecordedContainers(open!).map((container) => container.number)).toEqual(["MSKU1234567"]);
    const done = unrecordedBl({
      id: "bl1",
      blNumber: "BL1",
      client: "KAISH",
      consignee: "SENSIKI",
      dischargeDate: "2026-12-16",
      containers: [containers[0]],
      trips: [{ containerId: "c1", containerNumber: "MSKU1234567", truck: "KAA1", loadingDate: "2026-12-20" }],
    });
    expect(done).toBeNull();
  });

  it("keeps a multi-container BL until every container is recorded, and matches hyphenated numbers", () => {
    const partial = unrecordedBl({
      id: "bl2",
      blNumber: "BL2",
      client: "KAISH",
      consignee: "SENSIKI",
      dischargeDate: "2026-12-18",
      containers,
      trips: [{ containerId: null, containerNumber: "msku-1234567", truck: "KBB2", loadingDate: "2026-12-21" }],
    });
    expect(partial?.total).toBe(2);
    expect(partial?.recorded).toBe(1);
    expect(partial?.balance).toBe(1);
    expect(partial?.containers.find((container) => container.id === "c1")?.recorded).toBe(true);
    expect(partial?.containers.find((container) => container.id === "c2")?.recorded).toBe(false);
    expect(notRecordedContainers(partial!).map((container) => container.number)).toEqual(["MSKU 7654321"]);
    expect(partial?.containers).toHaveLength(2);
    expect(partial?.containers.find((container) => container.id === "c1")).toMatchObject({ recorded: true, truck: "KBB2", loadingDate: "2026-12-21" });
    expect(unrecordedMatches(partial!, "sensiki")).toBe(true);
    expect(unrecordedMatches(partial!, "MSKU7654321")).toBe(true);
    expect(unrecordedMatches(partial!, "OTHER")).toBe(false);
  });

  it("keeps a D.O-paid BL that has no container numbers yet", () => {
    const row = unrecordedBl({
      id: "bl3",
      blNumber: "BL3",
      client: "ORIENT",
      consignee: "NO BOX",
      dischargeDate: "2026-12-20",
      containers: [],
      trips: [],
    });
    expect(row?.note).toMatch(/No container numbers/);
    expect(row?.balance).toBe(1);
  });

  it("compares a stored container count with recorded trips when numbers are not listed", () => {
    const partial = unrecordedBl({
      id: "bl4",
      blNumber: "BL4",
      client: "KAISH",
      consignee: "COUNT ONLY",
      dischargeDate: "2026-12-20",
      containers: [],
      expectedCount: 3,
      trips: [{ containerId: null, containerNumber: "", truck: "KAA9", loadingDate: "2026-12-22" }],
    });
    expect(partial?.total).toBe(3);
    expect(partial?.recorded).toBe(1);
    expect(partial?.balance).toBe(2);
    const done = unrecordedBl({
      id: "bl4",
      blNumber: "BL4",
      client: "KAISH",
      consignee: "COUNT ONLY",
      dischargeDate: "2026-12-20",
      containers: [],
      expectedCount: 3,
      trips: [
        { containerId: null, containerNumber: "", truck: "KAA9", loadingDate: "2026-12-22" },
        { containerId: null, containerNumber: "", truck: "KAB1", loadingDate: "2026-12-22" },
        { containerId: null, containerNumber: "", truck: "KAB2", loadingDate: "2026-12-23" },
      ],
    });
    expect(done).toBeNull();
  });

  it("keeps only BLs discharged after 15 Dec 2026 and excludes a missing discharge date", () => {
    expect(dischargedAfterCutoff("2026-12-15")).toBe(false);
    expect(dischargedAfterCutoff("2026-12-16")).toBe(true);
    expect(dischargedAfterCutoff("2026-12-14")).toBe(false);
    expect(dischargedAfterCutoff(null)).toBe(false);
    expect(dischargedAfterCutoff("")).toBe(false);
    expect(blDischargeDate({ blDischargeDate: "2026-12-10", containerDischargeDates: ["2026-12-18", "2026-12-16"] })).toBe("2026-12-16");
    expect(blDischargeDate({ blDischargeDate: "2026-12-20", containerDischargeDates: [null, null] })).toBe("2026-12-20");
    expect(blDischargeDate({ blDischargeDate: null, containerDischargeDates: [] })).toBeNull();
  });
});
