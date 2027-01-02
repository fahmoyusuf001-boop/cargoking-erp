import { describe, expect, it } from "vitest";
import { accountingBreakdown } from "../src/lib/office";
import {
  equipmentHint,
  quoteTransport,
  transportTypeFromIso,
  transportTypeFromStored,
  specialCargoCounts,
  specialCargoLabel,
  underRateCard,
} from "../src/lib/transport-rates";

const rates = [
  { containerType: "NORMAL", destinationKey: "nairobi", destination: "Nairobi", amountKes: 145000, permitKes: 0 },
  { containerType: "OPEN_TOP", destinationKey: "nairobi", destination: "NAIROBI", amountKes: 200000, permitKes: 0 },
];

describe("transport rate card", () => {
  it("reads open top, flat rack and reefer from ISO codes", () => {
    expect(transportTypeFromIso("45U1")).toBe("OPEN_TOP");
    expect(transportTypeFromIso("42U1")).toBe("OPEN_TOP");
    expect(transportTypeFromIso("22U1")).toBe("OPEN_TOP");
    expect(transportTypeFromIso("42P3")).toBe("FLAT_RACK");
    expect(transportTypeFromIso("45R1")).toBe("REEFER");
    expect(transportTypeFromStored({ containerType: "HIGH_CUBE", transportType: "NORMAL" })).toBe("NORMAL");
    expect(transportTypeFromStored({ containerType: "HIGH_CUBE", dg: true })).toBe("DG");
  });

  it("flags descriptions that hint at special equipment", () => {
    expect(equipmentHint({ description: "GLASS MACHINES OT" })).toBe("OPEN TOP");
    expect(equipmentHint({ description: "steel", sizes: ["40 FLAT RACK"] })).toBe("FLAT RACK");
    expect(equipmentHint({ description: "OOG machinery" })).toBe("OOG");
    expect(equipmentHint({ description: "glass machines" })).toBeNull();
  });

  it("bills open top Nairobi at 200,000 and blocks a special type with no rate", () => {
    const open = quoteTransport({
      destination: "NAIROBI",
      rates,
      containers: [{ transportType: "OPEN_TOP" }, { transportType: "OPEN_TOP" }],
    });
    expect(open.blocked).toBeNull();
    expect(open.total).toBe(400000);
    expect(open.label).toBe("TRANSPORTATION (2 × KSH 200,000 OPEN TOP — NAIROBI)");
    const missing = quoteTransport({
      destination: "NAIROBI",
      rates,
      containers: [{ transportType: "FLAT_RACK" }],
    });
    expect(missing.blocked).toContain("FLAT RACK");
    expect(underRateCard(145000, 200000)).toBe(true);
    expect(underRateCard(200000, 200000)).toBe(false);
  });

  it("prints the rate-card label on the statement breakdown", () => {
    const money = accountingBreakdown({
      cargoType: "CONTAINERIZED",
      portCfs: 0,
      shippingAmount: 0,
      shippingCurrency: "KSH",
      kraFacilitation: 0,
      operations: 0,
      transportation: 400000,
      transportPerContainer: 200000,
      containerCount: 2,
      transportLabel: "TRANSPORTATION (2 × KSH 200,000 OPEN TOP — NAIROBI)",
      destination: "NAIROBI",
      extraTransport: 0,
      other: [],
    });
    expect(money.lines.find((line) => line.key === "transportation")?.label).toBe("TRANSPORTATION (2 × KSH 200,000 OPEN TOP — NAIROBI)");
    expect(money.totalKsh).toBe(400000);
  });

  it("labels special cargo and counts open top and DG", () => {
    expect(specialCargoLabel({ transportType: "OPEN_TOP" })).toBe("OPEN TOP");
    expect(specialCargoLabel({ dg: true, transportType: "NORMAL" })).toBe("DG");
    expect(specialCargoLabel({ transportType: "NORMAL" })).toBeNull();
    expect(specialCargoCounts([{ label: "OPEN TOP" }, { label: "DG" }, { label: "OPEN TOP" }]).text).toBe("Special cargo: 2 Open Top, 1 Dangerous (DG)");
  });
});

describe("special cargo card scope", () => {
  it("hides the card for fuel, spares, job-card and empty-return only logins", async () => {
    const { hidesSpecialCargoCard, makePrincipal } = await import("../src/lib/permissions");
    expect(hidesSpecialCargoCard(makePrincipal(["PUMP_ATTENDANT"]))).toBe(true);
    expect(hidesSpecialCargoCard(makePrincipal(["SPARES_CLERK"]))).toBe(true);
    expect(hidesSpecialCargoCard(makePrincipal(["JOB_CARD_CLERK"], { jobCardClerk: true }))).toBe(true);
    expect(hidesSpecialCargoCard(makePrincipal(["OTHER"], { sparesManager: true }))).toBe(true);
    expect(hidesSpecialCargoCard(makePrincipal(["EMPTY"]))).toBe(true);
    expect(hidesSpecialCargoCard(makePrincipal(["TRANSPORT_CLERK"]))).toBe(false);
    expect(hidesSpecialCargoCard(makePrincipal(["SUPER_ADMIN"]))).toBe(false);
  });
});
