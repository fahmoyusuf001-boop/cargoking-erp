import { describe, expect, it } from "vitest";
import {
  delayDays,
  delayReasonIssue,
  fleetCompany,
  isDelayedDays,
  truckPlateMatches,
  weekEnd,
  weekStart,
  worstPerformers,
  truckTripCount,
} from "../src/lib/truck-performance";

describe("truck search and performance", () => {
  it("matches a truck plate with or without spaces", () => {
    expect(truckPlateMatches("KDV 123A", "kdv123")).toBe(true);
    expect(truckPlateMatches("KAA1", "KBB")).toBe(false);
  });

  it("keeps Truck Performance to Cargoking and Nexus", () => {
    expect(fleetCompany({ ownerCompany: "CARGOKING" })).toBe("CARGOKING");
    expect(fleetCompany({ ownerCompany: "NEXUS" })).toBe("NEXUS");
    expect(fleetCompany({ ownerCompany: "", ownFleet: true })).toBe("CARGOKING");
    expect(fleetCompany({ ownerCompany: "", transporterName: "Cargoking Express Ltd" })).toBe("CARGOKING");
    expect(fleetCompany({ ownerCompany: "", transporterName: "Nexus" })).toBe("NEXUS");
    expect(fleetCompany({ ownerCompany: "OTHER", transporterName: "Nexus Haulage" })).toBeNull();
    expect(fleetCompany({ ownerCompany: "OTHER", transporterName: "Salim" })).toBeNull();
  });

  it("flags a delay only after more than 2 days", () => {
    expect(delayDays("2026-12-16", "2026-12-18")).toBe(2);
    expect(isDelayedDays(2)).toBe(false);
    expect(isDelayedDays(3)).toBe(true);
  });

  it("requires mechanical duration and whether the client was charged", () => {
    expect(delayReasonIssue({ reasonType: "MECHANICAL" })).toMatch(/how long/);
    expect(delayReasonIssue({ reasonType: "MECHANICAL", mechanicalDuration: "6 hours" })).toBeNull();
    expect(delayReasonIssue({ reasonType: "CLIENT_OFFLOAD" })).toMatch(/charged/);
    expect(delayReasonIssue({ reasonType: "CLIENT_OFFLOAD", clientCharged: "yes", clientChargeAmount: "5000" })).toBeNull();
    expect(delayReasonIssue({ reasonType: "PORT" })).toBeNull();
  });

  it("counts weekly and monthly trips and lists trucks under 8 trips", () => {
    expect(weekStart("2026-12-19")).toBe("2026-12-14");
    expect(weekEnd("2026-12-19")).toBe("2026-12-20");
    const trips = [
      { id: "1", truckId: "a", loadingDate: "2026-12-15", container: "MSKU1", client: "KAISH", open: false },
      { id: "2", truckId: "a", loadingDate: "2026-12-16", container: "MSKU2", client: "KAISH", open: true },
      { id: "3", truckId: "b", loadingDate: "2026-11-30", container: "MSKU3", client: "KAISH", open: false },
    ];
    expect(truckTripCount(trips, "a", "2026-12-14", "2026-12-20")).toBe(2);
    expect(truckTripCount(trips, "a", "2026-12-01", "2026-12-31")).toBe(2);
    const worst = worstPerformers([{ id: "a" }, { id: "b" }, { id: "c" }], trips, "2026-12-01", "2026-12-31");
    expect(worst.map((row) => [row.truck.id, row.trips])).toEqual([["b", 0], ["c", 0], ["a", 2]]);
  });
});
