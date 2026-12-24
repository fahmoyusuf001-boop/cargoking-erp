import { describe, expect, it } from "vitest";
import { unrecordedBl, unrecordedMatches } from "../src/lib/unrecorded-trips";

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
      containers: [containers[0]],
      trips: [],
    });
    expect(open?.balance).toBe(1);
    const done = unrecordedBl({
      id: "bl1",
      blNumber: "BL1",
      client: "KAISH",
      consignee: "SENSIKI",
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
      containers,
      trips: [{ containerId: null, containerNumber: "msku-1234567", truck: "KBB2", loadingDate: "2026-12-21" }],
    });
    expect(partial?.total).toBe(2);
    expect(partial?.recorded).toBe(1);
    expect(partial?.balance).toBe(1);
    expect(partial?.containers.find((container) => container.id === "c1")?.recorded).toBe(true);
    expect(partial?.containers.find((container) => container.id === "c2")?.recorded).toBe(false);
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
});
