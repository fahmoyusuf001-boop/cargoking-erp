import { describe, expect, it } from "vitest";
import {
  DEFAULT_OWN_FLEET_DESTINATIONS,
  DEFAULT_OWN_FLEET_WEIGHT_KG,
  containersNeedingReadyMail,
  containersNeedingStageMail,
  destinationMatchesOwnFleet,
  destinationRuleFor,
  groupOwnFleetByStation,
  groupOwnFleetDigest,
  isLightOwnFleetWeight,
  ownFleetDigestDue,
  ownFleetDigestMail,
  ownFleetEntryLabel,
  ownFleetEntryPendingMail,
  ownFleetPartyLabel,
  alertEmailIssue,
  ownFleetMailRecipients,
  ownFleetRecipientEmails,
  ownFleetNoticeStage,
  ownFleetReadyMail,
  ownFleetStageLabel,
  ownFleetStationBadge,
  reservedTruckIssue,
  truckOwnerNameAllowed,
  trucksForReservedContainer,
  DEFAULT_OWN_FLEET_TRUCK_OWNERS,
  ownFleetStationChips,
  parseOwnFleetSettings,
  sortOwnFleetMatches,
  weightFitsOwnFleetRule,
  type OwnFleetMatchRow,
} from "../src/lib/own-fleet-loads";
import { canReleaseOwnFleetReservation, canSeeOwnFleetLoads, makePrincipal } from "../src/lib/permissions";

function row(partial: Partial<OwnFleetMatchRow> & Pick<OwnFleetMatchRow, "containerId" | "containerNumber" | "stage">): OwnFleetMatchRow {
  return {
    blId: "bl1",
    blNumber: "BL1",
    client: "KAISH",
    consignee: "DEMO Inland Mills",
    partyLabel: "DEMO Inland Mills",
    entryLabel: "26MBAIM406890800 - 31/12/2026",
    weightKg: 18000,
    destination: "NAIROBI",
    stageLabel: ownFleetStageLabel(partial.stage, partial.missing ?? null),
    missing: null,
    noticeStage: ownFleetNoticeStage(partial.stage, partial.missing ?? null),
    station: "MCT",
    stationKey: "mct",
    stationBadge: "MCT",
    daysSinceDo: 1,
    reservedByName: null,
    reservedAt: null,
    reservedById: null,
    ...partial,
  };
}

describe("own-fleet destination matching", () => {
  it("matches Nairobi, ICD Nairobi, Embakasi, Athi River and Athi River ICD variants", () => {
    expect(destinationMatchesOwnFleet("NAIROBI")).toBe(true);
    expect(destinationMatchesOwnFleet("ICD Nairobi")).toBe(true);
    expect(destinationMatchesOwnFleet("nairobi icd")).toBe(true);
    expect(destinationMatchesOwnFleet("Embakasi")).toBe(true);
    expect(destinationMatchesOwnFleet("ICD EMBAKASI")).toBe(true);
    expect(destinationMatchesOwnFleet("Athi River")).toBe(true);
    expect(destinationMatchesOwnFleet("ATHI-RIVER ICD")).toBe(true);
    expect(destinationMatchesOwnFleet("ICD Athi River")).toBe(true);
    expect(destinationMatchesOwnFleet("MOMBASA")).toBe(false);
    expect(destinationMatchesOwnFleet("")).toBe(false);
  });

  it("uses the admin destination list", () => {
    const settings = parseOwnFleetSettings({ destinations: [{ name: "THIKA", anyWeight: false, weightThresholdKg: 20000 }] });
    expect(destinationMatchesOwnFleet("THIKA", settings.destinations)).toBe(true);
    expect(destinationMatchesOwnFleet("ICD THIKA", settings.destinations)).toBe(true);
    expect(destinationMatchesOwnFleet("NAIROBI", settings.destinations)).toBe(false);
  });
});

describe("own-fleet per-destination weight", () => {
  it("lets every Athi River container through, including heavy and unknown weights", () => {
    const athi = destinationRuleFor("ATHI RIVER ICD", DEFAULT_OWN_FLEET_DESTINATIONS)!;
    expect(athi.anyWeight).toBe(true);
    expect(weightFitsOwnFleetRule(32000, athi)).toBe(true);
    expect(weightFitsOwnFleetRule(null, athi)).toBe(true);
  });

  it("keeps Nairobi and other towns under the configured threshold", () => {
    const nairobi = destinationRuleFor("ICD Embakasi", DEFAULT_OWN_FLEET_DESTINATIONS)!;
    expect(nairobi.anyWeight).toBe(false);
    expect(nairobi.weightThresholdKg).toBe(DEFAULT_OWN_FLEET_WEIGHT_KG);
    expect(weightFitsOwnFleetRule(24999, nairobi)).toBe(true);
    expect(weightFitsOwnFleetRule(25000, nairobi)).toBe(false);
    expect(weightFitsOwnFleetRule(null, nairobi)).toBe(false);
    expect(isLightOwnFleetWeight(18000, 25000)).toBe(true);
    expect(isLightOwnFleetWeight(25000, 25000)).toBe(false);
  });

  it("reads a saved per-destination rule and the older single-threshold shape", () => {
    const next = parseOwnFleetSettings({
      destinations: [
        { name: "ATHI RIVER", anyWeight: true },
        { name: "NAIROBI", anyWeight: false, weightThresholdKg: 22000 },
      ],
    });
    expect(next.destinations[1].weightThresholdKg).toBe(22000);
    const legacy = parseOwnFleetSettings({ destinations: ["ATHI RIVER", "NAIROBI"], weightThresholdKg: 24000 });
    expect(legacy.destinations.find((rule) => rule.name === "ATHI RIVER")?.anyWeight).toBe(true);
    expect(legacy.destinations.find((rule) => rule.name === "NAIROBI")?.weightThresholdKg).toBe(24000);
    expect(legacy.allowedTruckOwners).toEqual(DEFAULT_OWN_FLEET_TRUCK_OWNERS);
  });
});

describe("reserved container truck owners", () => {
  it("matches Truck.ownerName exactly after trim and case, and hides other trucks", () => {
    expect(truckOwnerNameAllowed(" cargoking express ltd ")).toBe(true);
    expect(truckOwnerNameAllowed("ANZAL(CKING)")).toBe(true);
    expect(truckOwnerNameAllowed("BULLE/CKING")).toBe(true);
    expect(truckOwnerNameAllowed("BULLE CKING")).toBe(false);
    expect(truckOwnerNameAllowed("YUSSUF J. ABDI")).toBe(false);
    expect(truckOwnerNameAllowed("NEXUS")).toBe(false);
    const trucks = [
      { plate: "KDA200B", ownerName: "CARGOKING EXPRESS LTD" },
      { plate: "KDA100A", ownerName: "BULLE CKING" },
      { plate: "KDA700G", ownerName: "YUSSUF J. ABDI" },
    ];
    expect(trucksForReservedContainer(trucks, true, DEFAULT_OWN_FLEET_TRUCK_OWNERS).map((truck) => truck.plate)).toEqual(["KDA200B"]);
    expect(trucksForReservedContainer(trucks, false, DEFAULT_OWN_FLEET_TRUCK_OWNERS)).toHaveLength(3);
    expect(reservedTruckIssue({ reservedByName: null, ownerName: "BULLE CKING" })).toBeNull();
    expect(reservedTruckIssue({ containerNumber: "DMOU2100002", reservedByName: "Reene Wanjiku", ownerName: "CARGOKING EXPRESS LTD" })).toBeNull();
    expect(reservedTruckIssue({ containerNumber: "DMOU2100002", reservedByName: "Reene Wanjiku", ownerName: "BULLE CKING" })).toMatch(/reserved for CK trucks by Reene Wanjiku/);
    expect(reservedTruckIssue({ containerNumber: "DMOU2100002", reservedByName: "Reene Wanjiku", otherTruck: true })).toMatch(/Release the reservation first/);
  });
});

describe("own-fleet consignee and entry labels", () => {
  it("shows the consignee, and falls back to a labelled client", () => {
    expect(ownFleetPartyLabel("Northline Commodities", "KAISH")).toBe("Northline Commodities");
    expect(ownFleetPartyLabel("", "KAISH")).toBe("Client: KAISH");
    expect(ownFleetPartyLabel("—", "SMART")).toBe("Client: SMART");
  });

  it("formats a registered entry as number and DD/MM/YYYY in Nairobi", () => {
    expect(ownFleetEntryLabel("26MBAIM406890800", "2026-12-31")).toBe("26MBAIM406890800 - 31/12/2026");
    expect(ownFleetEntryLabel("26MBAIM406890800", new Date("2026-12-30T21:30:00.000Z"))).toBe("26MBAIM406890800 - 31/12/2026");
    expect(ownFleetEntryLabel("", "2026-12-31")).toBe("No entry yet");
    expect(ownFleetEntryLabel(null, null)).toBe("No entry yet");
  });
});

describe("own-fleet stages, sort and mail dedupe", () => {
  it("labels entry registered with D.O. pending and marks the two email stages", () => {
    expect(ownFleetStageLabel("awaiting", "do")).toBe("Entry registered — D.O. pending, push for D.O.");
    expect(ownFleetNoticeStage("awaiting", "do")).toBe("entry_pending");
    expect(ownFleetNoticeStage("pending", null)).toBe("ready");
    expect(ownFleetNoticeStage("gateout", null)).toBe(null);
  });

  it("sorts ready to load first, then lightest", () => {
    const sorted = sortOwnFleetMatches([
      row({ containerId: "a", containerNumber: "B", stage: "awaiting", missing: "do", weightKg: 12000 }),
      row({ containerId: "b", containerNumber: "C", stage: "pending", weightKg: 21000 }),
      row({ containerId: "c", containerNumber: "A", stage: "pending", weightKg: 15000 }),
    ]);
    expect(sorted.map((item) => item.containerNumber)).toEqual(["A", "C", "B"]);
  });

  it("emails each container once per stage", () => {
    expect(containersNeedingReadyMail(["c1", "c2", "c1"], ["c2"])).toEqual(["c1"]);
    expect(containersNeedingStageMail(["c1", "c2"], ["c1"])).toEqual(["c2"]);
    expect(containersNeedingStageMail(["c1"], ["c1"])).toEqual([]);
  });

  it("sends the digest from 08:00 Nairobi and not before", () => {
    const before = new Date("2027-01-01T04:59:00.000Z");
    const atEight = new Date("2027-01-01T05:00:00.000Z");
    expect(ownFleetDigestDue(before, null)).toBe(false);
    expect(ownFleetDigestDue(atEight, null)).toBe(true);
    expect(ownFleetDigestDue(atEight, "2027-01-01")).toBe(false);
  });

  it("mails flagged users who have an email, and groups the digest by stage", () => {
    expect(ownFleetMailRecipients([
      { email: "reene@cargokingexp.co.ke", ownFleetAllocator: true, active: true },
      { email: "admin@cargokingexp.co.ke", ownFleetAllocator: false, active: true },
      { email: "", ownFleetAllocator: true, active: true },
    ])).toEqual(["reene@cargokingexp.co.ke"]);
    expect(ownFleetRecipientEmails({ email: "reene@cargokingexp.co.ke" })).toEqual(["reene@cargokingexp.co.ke"]);
    expect(ownFleetRecipientEmails({ email: "reene@cargokingexp.co.ke", alertEmail: "fleet.alerts@cargokingexp.co.ke" })).toEqual([
      "reene@cargokingexp.co.ke",
      "fleet.alerts@cargokingexp.co.ke",
    ]);
    expect(ownFleetRecipientEmails({ email: "reene@cargokingexp.co.ke", alertEmail: "Reene@Cargokingexp.co.ke" })).toEqual(["reene@cargokingexp.co.ke"]);
    expect(ownFleetMailRecipients([
      { email: "reene@cargokingexp.co.ke", alertEmail: "fleet.alerts@cargokingexp.co.ke", ownFleetAllocator: true, active: true },
      { email: "irene@cargokingexp.co.ke", alertEmail: "fleet.alerts@cargokingexp.co.ke", ownFleetAllocator: true, active: true },
    ])).toEqual(["reene@cargokingexp.co.ke", "fleet.alerts@cargokingexp.co.ke", "irene@cargokingexp.co.ke"]);
    expect(alertEmailIssue("")).toBeNull();
    expect(alertEmailIssue("not-an-email")).toMatch(/valid extra alert email/);
    expect(alertEmailIssue("ok@cargokingexp.co.ke")).toBeNull();
    const groups = groupOwnFleetDigest([
      row({ containerId: "1", containerNumber: "R1", stage: "pending" }),
      row({ containerId: "2", containerNumber: "E1", stage: "awaiting", missing: "do" }),
      row({ containerId: "3", containerNumber: "G1", stage: "gateout" }),
    ]);
    expect(groups.ready).toHaveLength(1);
    expect(groups.entryPending).toHaveLength(1);
    expect(groups.other).toHaveLength(1);
    const digest = ownFleetDigestMail([
      row({ containerId: "1", containerNumber: "R1", stage: "pending" }),
      row({ containerId: "2", containerNumber: "E1", stage: "awaiting", missing: "do" }),
    ], "2027-01-01", "https://erp.cargokingexp.co.ke");
    expect(digest.html).toContain("Ready to load");
    expect(digest.html).toContain("Consignee");
    expect(digest.html).toContain("26MBAIM406890800 - 31/12/2026");
    expect(digest.html).toContain("Entry registered — D.O. pending, push for D.O.");
    expect(digest.html).toContain("/brand/logo.png");
    expect(digest.html).toContain("Station: MCT");
    expect(ownFleetReadyMail(row({ containerId: "1", containerNumber: "R1", stage: "pending" }), "https://erp.cargokingexp.co.ke").subject).toMatch(/ready/i);
    expect(ownFleetEntryPendingMail(row({ containerId: "2", containerNumber: "E1", stage: "awaiting", missing: "do" }), "https://erp.cargokingexp.co.ke").subject).toMatch(/D\.O\. pending/);
  });

  it("uses Field Loading station chips and groups the digest by station", () => {
    expect(ownFleetStationBadge({ key: "foc", label: "FOC" })).toBe("FOCUS");
    expect(ownFleetStationBadge({ key: "port", label: "PORT / CNT" })).toBe("PORT / CNT");
    const chips = ownFleetStationChips([
      { stationKey: "foc", station: "FOC" },
      { stationKey: "foc", station: "FOC" },
      { stationKey: "mct", station: "MCT" },
      { stationKey: "unassigned", station: "Unassigned" },
    ]);
    expect(chips.map((chip) => `${chip.label}:${chip.count}`)).toEqual([
      "All:4",
      "PORT / CNT:0",
      "MCT:1",
      "FOC:2",
      "AUT:0",
      "ICD:0",
      "Unassigned:1",
    ]);
    const grouped = groupOwnFleetByStation([
      row({ containerId: "1", containerNumber: "R1", stage: "pending", station: "FOC", stationKey: "foc", stationBadge: "FOCUS" }),
      row({ containerId: "2", containerNumber: "R2", stage: "pending", station: "MCT", stationKey: "mct", stationBadge: "MCT" }),
    ]);
    expect(grouped.map((group) => group.label)).toEqual(["MCT", "FOCUS"]);
    const digest = ownFleetDigestMail([
      row({ containerId: "1", containerNumber: "R1", stage: "pending", station: "FOC", stationKey: "foc", stationBadge: "FOCUS" }),
      row({ containerId: "2", containerNumber: "R2", stage: "pending", station: "MCT", stationKey: "mct", stationBadge: "MCT" }),
      row({ containerId: "3", containerNumber: "E1", stage: "awaiting", missing: "do", station: "PORT / CNT", stationKey: "port", stationBadge: "PORT / CNT" }),
    ], "2027-01-01", "https://erp.cargokingexp.co.ke");
    expect(digest.html).toContain("Station: FOCUS");
    expect(digest.html).toContain("Station: MCT");
    expect(digest.html).toContain("Station: PORT / CNT");
    expect(digest.text).toContain("Station: FOCUS");
    expect(ownFleetReadyMail(row({ containerId: "1", containerNumber: "R1", stage: "pending", stationBadge: "FOCUS" }), "https://erp.cargokingexp.co.ke").html).toContain("Station: FOCUS");
    expect(ownFleetEntryPendingMail(row({ containerId: "2", containerNumber: "E1", stage: "awaiting", missing: "do", stationBadge: "AUT" }), "https://erp.cargokingexp.co.ke").html).toContain("Station: AUT");
  });
});

describe("own-fleet allocator access", () => {
  it("lets admins and flagged users see the panel, and lets the reserver or an admin release it", () => {
    expect(canSeeOwnFleetLoads(makePrincipal(["OWNER"]))).toBe(true);
    expect(canSeeOwnFleetLoads(makePrincipal(["TRANSPORT_CLERK"], { ownFleetAllocator: true }))).toBe(true);
    expect(canSeeOwnFleetLoads(makePrincipal(["TRANSPORT_CLERK"]))).toBe(false);
    const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "reene", ownFleetAllocator: true });
    expect(canReleaseOwnFleetReservation(clerk, "reene")).toBe(true);
    expect(canReleaseOwnFleetReservation(clerk, "other")).toBe(false);
    expect(canReleaseOwnFleetReservation(makePrincipal(["OWNER"], { id: "admin" }), "reene")).toBe(true);
  });
});
