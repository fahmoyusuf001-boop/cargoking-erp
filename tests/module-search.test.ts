import { describe, expect, it } from "vitest";
import { codeMatches, compactCode, deliveryAbsence, deliveryTab, moduleNotice, searchAction, type ShipmentFacts } from "../src/lib/module-search";

const file = (over: Partial<ShipmentFacts> = {}): ShipmentFacts => ({
  id: "bl1",
  blNumber: "GGZ3237391",
  client: "KAISH",
  vessel: "KOTA CABAR",
  recordedOn: "2026-12-01",
  eta: "2026-12-20",
  arrivalDate: null,
  dischargeDate: null,
  gateInDate: null,
  closedAt: null,
  containerNumbers: ["MSCU123"],
  inDelivery: false,
  issued: false,
  issuedAt: null,
  paid: false,
  paidAt: null,
  telexNo: false,
  telexNoAt: null,
  awaitingAccounts: false,
  requestedAt: null,
  awaitingPay: false,
  approvedAt: null,
  rejected: false,
  rejectedAt: null,
  hasTrip: false,
  inEmpty: false,
  updatesTab: "vessel",
  ...over,
});

const open = { delivery: true, updates: true, transport: true, empty: true, accounts: true };

describe("module search", () => {
  it("ignores spaces and case when matching a number", () => {
    expect(compactCode(" ggz 3237391 ")).toBe("GGZ3237391");
    expect(codeMatches("GGZ3237391", "3237391")).toBe(true);
    expect(codeMatches("GGZ 3237391", "ggz3237391")).toBe(true);
    expect(codeMatches("OTHER", "3237391")).toBe(false);
  });

  it("keeps the top search inside the module", () => {
    expect(searchAction("/delivery?tab=status", "/search")).toBe("/delivery");
    expect(searchAction("/updates/abc", "/search")).toBe("/updates");
    expect(searchAction("/customs/previous-values", "/search")).toBe("/customs/previous-values");
    expect(searchAction("/", "/search")).toBe("/search");
    expect(searchAction("/", "/delivery")).toBe("/delivery");
  });

  it("puts an approved file on Approved Payments and keeps the approval time", () => {
    const hit = deliveryTab(file({
      inDelivery: true,
      awaitingPay: true,
      approvedAt: new Date("2026-12-15T08:53:00.000Z"),
    }));
    expect(hit?.tab).toBe("approved");
    expect(hit?.text).toMatch(/Approved Payments, approved /);
    expect(hit?.text).toMatch(/EAT/);
    expect(deliveryTab(file({ inDelivery: true, awaitingPay: true, approvedAt: null }))?.text).toBe("GGZ3237391 is in Approved Payments");
  });

  it("says where a file is when it is not in Delivery Order", () => {
    expect(deliveryAbsence(null)).toBe("Shipment not recorded by Updates Team. Kindly reach out to them.");
    expect(deliveryAbsence(file(), "2026-12-15")).toMatch(/Recorded by Updates on 01\/12\/2026\. Vessel KOTA CABAR, ETA 20\/12\/2026 - not yet arrived\./);
    expect(deliveryAbsence(file({ vessel: "" }), "2026-12-15")).toBe("Recorded by Updates on 01/12/2026. ETA 20/12/2026 - not yet arrived.");
    expect(deliveryAbsence(file({ eta: "2026-12-01", arrivalDate: "2026-12-01" }), "2026-12-15")).toBe("Vessel arrived - containers not yet discharged for this BL.");
    expect(deliveryAbsence(file({ dischargeDate: "2026-12-10", inDelivery: false }))).toMatch(/Discharged on 10\/12\/2026 but not in Fresh Files/);
    expect(deliveryAbsence(file({ issued: true, issuedAt: new Date("2026-12-15T08:53:00.000Z") }))).toMatch(/^D\.O issued on /);
  });

  it("does not send a delivery miss to the trip card", () => {
    const notice = moduleNotice("delivery", null, open);
    expect(notice.text).toMatch(/Updates Team/);
    expect(notice.href).toBeUndefined();
    const trip = moduleNotice("transport", file({ hasTrip: true }), open);
    expect(trip.href).toMatch(/\/transport\/month/);
    const elsewhere = moduleNotice("customs", file({ inDelivery: true, awaitingPay: true, approvedAt: null }), { ...open, delivery: false, updates: false });
    expect(elsewhere.href).toBeUndefined();
  });
});
