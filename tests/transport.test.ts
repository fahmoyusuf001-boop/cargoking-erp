import { execFileSync } from "child_process";
import { writeFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { smsText } from "../src/lib/sms";
import { tripStatementPdf } from "../src/lib/transport-pdf";
import { canPayTransport, makePrincipal, officeLinks } from "../src/lib/permissions";
import {
  CONTAINER_MISSING,
  containerShapeOk,
  detentionBanner,
  detentionBill,
  destinationSuggestions,
  fuelCharge,
  guaranteeTone,
  normaliseContainer,
  paymentDueDate,
  smsDue,
  transportGapMessage,
  fullPaymentIssue,
  netOwed,
  tripAmountIssue,
  eirPaymentIssue,
  emptyReturnLabel,
  tripEirReady,
  EMPTY_NOT_RETURNED,
  paymentProofIssues,
  tripNet,
  groupTruckOwners,
  ownerKey,
  truckMatchesQuery,
} from "../src/lib/transport";

describe("transport and empty return", () => {
  it("groups owner companies without splitting on case or spaces", () => {
    expect(ownerKey(" Salim ")).toBe(ownerKey("SALIM"));
    const groups = groupTruckOwners([
      { registration: "KAA1", truckType: "Flatbed", transporterName: "SALIM" },
      { registration: "KAA2", truckType: "Skeleton", transporterName: "Salim " },
      { registration: "KBB1", truckType: "Flatbed", transporterName: "Cargoking Express Ltd" },
      { registration: "KBB2", truckType: "Flatbed", transporterName: "Cargoking Express Ltd" },
    ]);
    expect(groups.map((group) => [group.label, group.trucks.length, group.flatbed, group.skeleton])).toEqual([
      ["CARGOKING EXPRESS LTD", 2, 2, 0],
      ["SALIM", 2, 1, 1],
    ]);
    expect(truckMatchesQuery({ registration: "KBH3175", transporterName: "Cargoking Express Ltd" }, "kbh")).toBe(true);
    expect(truckMatchesQuery({ registration: "KBH3175", transporterName: "Cargoking Express Ltd" }, "salim")).toBe(false);
  });

  it("puts Transport immediately before Empty Return", () => {
    const labels = officeLinks(makePrincipal(["OWNER"], { email: "admin@cargokingexp.co.ke" })).map((link) => link.label);
    expect(labels.indexOf("Transport")).toBe(labels.indexOf("Empty Return") - 1);
    expect(officeLinks(makePrincipal(["TRANSPORT_CLERK"])).map((link) => link.href)).toContain("/transport");
    expect(officeLinks(makePrincipal(["EMPTY"])).some((link) => link.href === "/transport")).toBe(false);
  });

  it("checks the container shape, the 14-day due date and own-truck pay", () => {
    expect(normaliseContainer("msku 1234567")).toBe("MSKU1234567");
    expect(normaliseContainer("msku-1234567")).toBe("MSKU1234567");
    expect(containerShapeOk("MSKU1234567")).toBe(true);
    expect(containerShapeOk("1234")).toBe(false);
    expect(CONTAINER_MISSING).toBe("Container not recorded on the system, kindly follow up with Updates team.");
    expect(paymentDueDate("2026-12-01")).toBe("2026-12-15");
    expect(netOwed({ base: 145000, extra: 0, fuel: 42980, paid: 0 })).toBe(102020);
    expect(netOwed({ base: 145000, extra: 0, fuel: 42980, paid: 102020 })).toBe(0);
    expect(netOwed({ base: 100, extra: 0, fuel: 150, paid: 0 })).toBe(0);
    expect(tripAmountIssue({ base: "145000", extra: "0", fuel: "42980" })).toBeNull();
    expect(tripAmountIssue({ base: "-1", extra: "0", fuel: "0" })).toMatch(/zero or more/);
    expect(tripAmountIssue({ base: "100", extra: "no", fuel: "0" })).toMatch(/zero or more/);
    expect(tripAmountIssue({ base: "", extra: "0", fuel: "0" })).toMatch(/required/);
    expect(tripAmountIssue({ base: "100", extra: "50", fuel: "0", nairobi: true })).toMatch(/Nairobi/);
    expect(netOwed({ base: 145000, extra: 0, fuel: 5000, paid: 0 })).toBe(140000);
    expect(netOwed({ base: 145000, extra: 0, fuel: 5000, mileage: 15000, paid: 0 })).toBe(125000);
    expect(netOwed({ base: 10000, extra: 0, fuel: 0, mileage: 15000, paid: 0 })).toBe(0);
    expect(eirPaymentIssue({ containerId: "box1", hasEir: false })).toBe(EMPTY_NOT_RETURNED);
    expect(eirPaymentIssue({ containerId: "box1", hasEir: true })).toBeNull();
    expect(eirPaymentIssue({ containerId: null, hasEir: false })).toBeNull();
    expect(emptyReturnLabel({ containerId: "box1", eirAttached: true })).toBe("Returned / EIR attached");
    expect(emptyReturnLabel({ containerId: "box1", eirAttached: false })).toBe("Not returned / No EIR");
    expect(emptyReturnLabel({ containerId: null, eirAttached: false })).toBe("No container");
    expect(tripEirReady({ containerId: "box1", eirAttached: false })).toBe(false);
    expect(tripEirReady({ containerId: "box1", eirAttached: true })).toBe(true);
    expect(tripEirReady({ containerId: null, eirAttached: false })).toBe(true);
    expect(tripNet({ own: true, base: 145000, payableExtra: 0, fuel: 42980 })).toBe(102020);
    expect(tripNet({ own: false, base: 50000, payableExtra: 8000, fuel: 1000, paid: 2000 })).toBe(55000);
    expect(canPayTransport(makePrincipal(["SUPER_ADMIN"]))).toBe(true);
    expect(canPayTransport(makePrincipal(["ACCOUNTANT"]))).toBe(false);
    expect(canPayTransport(makePrincipal(["ACCOUNTANT"], { grants: ["transport.pay"] }))).toBe(true);
    expect(canPayTransport(makePrincipal(["TRANSPORT_CLERK"]))).toBe(false);
    expect(fullPaymentIssue(102020, 102020)).toBeNull();
    expect(fullPaymentIssue(1000, 102020)).toMatch(/paid in full/);
    expect(paymentProofIssues({ mode: "CASH", hasProof: false })).toEqual(["Withdrawal proof is required for cash"]);
    expect(paymentProofIssues({ mode: "CASH", hasProof: true })).toEqual([]);
    expect(paymentProofIssues({ mode: "CHEQUE", chequeNumber: "  " })).toEqual(["Cheque number is required"]);
    expect(paymentProofIssues({ mode: "CHEQUE", chequeNumber: "004521" })).toEqual([]);
    expect(paymentProofIssues({ mode: "ONLINE" })).toEqual(["Paste the confirmation message or upload a screenshot"]);
    expect(paymentProofIssues({ mode: "ONLINE", confirmation: "Paid via M-Pesa" })).toEqual([]);
    expect(paymentProofIssues({ mode: "ONLINE", hasProof: true })).toEqual([]);
    expect(fuelCharge(20, 150.5)).toBe(3010);
  });

  it("suggests the same client's destination charge first and flags a partial load", () => {
    const ideas = destinationSuggestions(
      [
        { client: "OTHER", destination: "Nakuru", amount: 12000, container: "AAA" },
        { client: "KAISH", destination: "Nakuru", amount: 9000, container: "BBB" },
      ],
      "nakuru",
      "KAISH",
    );
    expect(ideas.prefill).toBe(9000);
    expect(ideas.rows[0].client).toBe("KAISH");
    expect(transportGapMessage({ consignee: "LANCEE", blNumber: "BL1", size: "40ft", total: 6, loaded: 5, days: 6 })).toBe("LANCEE, BL BL1, 6×40ft: 5 loaded, 1 not loaded for 6 days");
    expect(transportGapMessage({ consignee: "LANCEE", blNumber: "BL1", size: "40ft", total: 6, loaded: 5, days: 2 })).toBeNull();
  });

  it("colours the guarantee and bills detention without a typed rate", () => {
    expect(guaranteeTone(5)).toBe("green");
    expect(guaranteeTone(4)).toBe("amber");
    expect(guaranteeTone(0)).toBe("red");
    const bill = detentionBill({ size: "40FT", loadingDate: "2026-12-01", today: "2026-12-14", dropped: false, freeDays: 7 });
    expect(bill).toEqual({ days: 6, rate: 100, total: 600 });
    expect(detentionBill({ size: "20FT", loadingDate: "2026-12-01", today: "2026-12-14", dropped: true, freeDays: 7 })).toBeNull();
    expect(detentionBanner({ container: "MSKU1234567", client: "KAISH", size: "40FT", days: 6, rate: 100, total: 600 })).toContain("USD 100/day");
    expect(smsText(detentionBanner({ container: "MSKU1234567", client: "KAISH", size: "40FT", days: 6, rate: 100, total: 600 }))).toBe(
      "CARGOKING HQ ALERTS: ⚠️ MSKU1234567 (KAISH) is being charged USD 100/day as of today – 6 days overdue, USD 600 so far and growing. Return this container now.",
    );
    expect(smsDue(null, "2026-12-14")).toBe(true);
    expect(smsDue("2026-12-13", "2026-12-14")).toBe(false);
    expect(smsDue("2026-12-12", "2026-12-14")).toBe(true);
  });

  it("prints a transporter statement without the letterhead", async () => {
    const pdf = await tripStatementPdf({
      owner: "Nexus",
      from: "2026-12-01",
      to: "2026-12-31",
      rows: [{ date: "2026-12-01", truck: "KAA1 · ZF1", container: "DMOU7000001", emptyReturn: "Not returned / No EIR", blNumber: "DEMOBL-OPEN", client: "KAISH", destination: "Nairobi", base: 45000, extra: 0, fuel: 0, mileage: 0, net: 45000, due: "2026-12-15" }],
    });
    writeFileSync("/tmp/trip-statement.pdf", pdf);
    const text = execFileSync("pdftotext", ["-layout", "/tmp/trip-statement.pdf", "-"], { encoding: "utf8" });
    expect(text).toContain("CARGOKING EXPRESS LIMITED");
    expect(text).toContain("Trip statement");
    expect(text).toContain("Owner: Nexus");
    expect(text).toContain("01/12/2026 to 31/12/2026");
    expect(text).toContain("DMOU7000001");
    expect(text).toContain("Empty return");
    expect(text).toContain("Not returned / No EIR");
    expect(text).toContain("KAA1");
    expect(text).toContain("15/12/2026");
    expect(text).toContain("driver mileage deducted KSh 0.00");
    expect(text).toContain("net owed KSh 45,000.00");
    expect(text).toContain("loving memory");
    expect(text).toContain("Page 1 of 1");
    expect(text).not.toContain("Power Beyond Cargo");
  });
});
