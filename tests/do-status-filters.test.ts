import { describe, expect, it } from "vitest";
import { deliveryTab, type ShipmentFacts } from "../src/lib/module-search";
import {
  delayedOverFiveDays,
  lodgedOverTwoDays,
  matchesDoShippingLine,
  paidNotLodged,
  staysOnDoStatus,
} from "../src/lib/office";

const file = (over: Partial<ShipmentFacts> = {}): ShipmentFacts => ({
  id: "bl1",
  blNumber: "DEMOBL-OLD",
  client: "KAISH",
  vessel: "KOTA",
  recordedOn: "2026-12-01",
  eta: "2026-12-10",
  arrivalDate: "2026-12-10",
  dischargeDate: "2026-12-12",
  gateInDate: "2026-12-13",
  closedAt: null,
  containerNumbers: ["DMOU1"],
  inDelivery: true,
  issued: false,
  issuedAt: null,
  paid: true,
  paidAt: new Date("2026-12-20T08:00:00.000Z"),
  telexNo: false,
  telexNoAt: null,
  awaitingAccounts: false,
  requestedAt: null,
  awaitingPay: false,
  approvedAt: null,
  rejected: false,
  rejectedAt: null,
  hasTrip: false,
  inEmpty: true,
  updatesTab: "vessel",
  ...over,
});

describe("D.O Status telex split and filters", () => {
  it("keeps unanswered and Yes telex on D.O Status and moves Telex No to Telex pending", () => {
    expect(staysOnDoStatus({ doPaid: true, issued: false, telexConfirmed: null })).toBe(true);
    expect(staysOnDoStatus({ doPaid: true, issued: false, telexConfirmed: true })).toBe(true);
    expect(staysOnDoStatus({ doPaid: true, issued: false, telexConfirmed: false })).toBe(false);
    expect(staysOnDoStatus({ doPaid: true, issued: true, telexConfirmed: true })).toBe(false);
    expect(deliveryTab(file({ telexNo: true, telexNoAt: new Date("2026-12-21T08:00:00.000Z") }))?.tab).toBe("telex");
    expect(deliveryTab(file({ telexNo: false }))?.tab).toBe("status");
    expect(deliveryTab(file({ telexNo: false, issued: true, issuedAt: new Date("2026-12-22T08:00:00.000Z") }))?.tab).toBe("issued");
  });

  it("splits Paid & Not Lodged from Lodged more than 2 days", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    expect(paidNotLodged({ doPaid: true, lodged: false })).toBe(true);
    expect(paidNotLodged({ doPaid: true, lodged: true })).toBe(false);
    expect(lodgedOverTwoDays({ lodged: true, issued: false, lodgedAt: "2026-12-24T11:00:00.000Z" }, now)).toBe(true);
    expect(lodgedOverTwoDays({ lodged: true, issued: false, lodgedAt: "2026-12-24T13:00:00.000Z" }, now)).toBe(false);
    expect(lodgedOverTwoDays({ lodged: true, issued: true, lodgedAt: "2026-12-20T08:00:00.000Z" }, now)).toBe(false);
  });

  it("stacks shipping line with client and flags discharge older than 5 days", () => {
    const rows = [
      { clientLabel: "KAISH", shippingLine: "MAERSK", shippingDerived: null, dischargeDate: "2026-12-18" },
      { clientLabel: "KAISH", shippingLine: "", shippingDerived: "MSC", dischargeDate: "2026-12-21" },
      { clientLabel: "ORIENT", shippingLine: "maersk", shippingDerived: null, dischargeDate: "2026-12-01" },
    ];
    const stacked = rows.filter((row) => row.clientLabel === "KAISH" && matchesDoShippingLine(row, "Maersk"));
    expect(stacked).toHaveLength(1);
    expect(matchesDoShippingLine(rows[1], "msc")).toBe(true);
    expect(delayedOverFiveDays("2026-12-20", "2026-12-26")).toBe(true);
    expect(delayedOverFiveDays("2026-12-21", "2026-12-26")).toBe(false);
    expect(delayedOverFiveDays(null, "2026-12-26")).toBe(false);
  });
});
