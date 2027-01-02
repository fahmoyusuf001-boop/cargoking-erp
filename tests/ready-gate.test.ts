import { describe, expect, it } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import {
  assertReadyAction,
  missingItems,
  overrideStillCovers,
  readyDecision,
  storageClockDue,
  visibleMissing,
  type ReadyInput,
} from "../src/lib/ready-gate";

function empty(cargo: ReadyInput["cargoType"]): ReadyInput {
  return {
    cargoType: cargo,
    clientKraPin: null,
    eta: null,
    goodsDescription: null,
    allocatedToId: null,
    cfsOrPort: null,
    arrivalDate: null,
    pickupOrderDate: null,
    doDate: null,
    freeDays: 4,
    customsValue: null,
    dutyRate: null,
    containers: [],
    looseLines: [],
    trips: [],
    charges: [],
    slots: [],
    guarantees: [],
    customs: { idfNumber: null, entryNumber: null, entryDate: null, releaseDate: null },
    holdsOpen: 0,
    flags: {
      depositRequested: false,
      depositReceived: false,
      invoiceIssued: false,
      balanceReceived: false,
      profitReviewed: false,
      facilitationReleaseOk: false,
      facilitationLoadingOk: false,
      facilitationDecided: false,
      onStatement: false,
      remarshallingIncurred: false,
      escortRequired: false,
    },
    waivers: [],
    now: "2026-11-29",
  };
}

function charge(
  kind: string,
  amount: number,
  opts: { paid?: boolean; invoice?: boolean; payment?: boolean; status?: string } = {},
): ReadyInput["charges"][number] {
  return {
    kind,
    amount,
    status: opts.status ?? (opts.paid ? "PAID" : "PRICED"),
    invoiceAttached: opts.invoice ?? false,
    paymentAttached: opts.payment ?? false,
  };
}

function completeContainerised(): ReadyInput {
  const input = empty("CONTAINERISED");
  input.clientKraPin = "A000000000X";
  input.eta = "2026-11-02";
  input.goodsDescription = "DEMO steel pipes";
  input.allocatedToId = "staff-1";
  input.cfsOrPort = "DEMO Port";
  input.arrivalDate = "2026-11-03";
  input.pickupOrderDate = "2026-11-06";
  input.doDate = "2026-11-05";
  input.customsValue = 1_000_000;
  input.dutyRate = 0.25;
  input.containers = [{ number: "DMOU1100001", size: "40", type: "HC", dischargeDate: "2026-11-03" }];
  input.customs = {
    idfNumber: "IDF-DEMO-1",
    entryNumber: "26DEMO0000001",
    entryDate: "2026-11-04",
    releaseDate: "2026-11-05",
  };
  input.slots = [
    "bl_copy",
    "commercial_invoice",
    "packing_list",
    "client_instruction",
    "idf",
    "coc",
    "entry",
    "release_order",
    "delivery_order",
    "pickup_order",
    "gate_pass",
    "eir_full",
  ];
  input.trips = [
    {
      destination: "Nairobi",
      outsideNairobi: false,
      carrier: "DEMO 001K",
      loadingDate: "2026-11-06",
      deliveryDate: "2026-11-07",
      pod: true,
      extraRecorded: false,
      extraWaived: false,
    },
  ];
  input.guarantees = [
    {
      depot: "DEMO Depot",
      expiryDate: "2026-12-01",
      letterAttached: true,
      dropStatus: "CONFIRMED",
      dropDate: "2026-11-10",
      eirAttached: true,
      refundStatus: "RECEIVED",
    },
  ];
  input.charges = [
    charge("IDF_FEE", 35_000, { invoice: true }),
    charge("IMPORT_DUTY", 250_000, { paid: true, invoice: true, payment: true }),
    charge("EXCISE", 0),
    charge("CUSTOMS_VAT", 200_000, { invoice: true }),
    charge("RDL", 20_000, { invoice: true }),
    charge("VERIFICATION", 5_000, { invoice: true }),
    charge("CFS_HANDLING", 45_000, { paid: true, invoice: true, payment: true }),
    charge("SHIPPING_LOCAL", 60_000, { paid: true, invoice: true, payment: true }),
    charge("DO_FEE", 15_000, { invoice: true }),
    charge("TRANSPORT", 120_000, { invoice: true }),
    charge("FUEL", 40_000),
    charge("DRIVER_ALLOWANCE", 8_000),
    charge("TOLLS", 3_000),
    charge("OFFLOADING", 6_000),
    charge("AGENCY", 30_000, { invoice: true }),
  ];
  input.flags = {
    depositRequested: true,
    depositReceived: true,
    invoiceIssued: true,
    balanceReceived: true,
    profitReviewed: true,
    facilitationReleaseOk: true,
    facilitationLoadingOk: true,
    facilitationDecided: true,
    onStatement: true,
    remarshallingIncurred: false,
    escortRequired: false,
  };
  return input;
}

describe("ready gate", () => {
  it("passes a complete containerised file", () => {
    expect(missingItems(completeContainerised())).toEqual([]);
  });

  it("blocks paid amounts that have no proof", () => {
    const input = completeContainerised();
    const duty = input.charges.find((row) => row.kind === "IMPORT_DUTY");
    if (!duty) throw new Error("missing duty");
    duty.paymentAttached = false;
    const keys = missingItems(input).map((row) => row.key);
    expect(keys).toContain("charge_import_duty");
  });

  it("allows a paid amount without proof when the setting is off", () => {
    const input = completeContainerised();
    const duty = input.charges.find((row) => row.kind === "IMPORT_DUTY");
    if (!duty) throw new Error("missing duty");
    duty.paymentAttached = false;
    expect(missingItems(input, { paidRequiresProof: false })).toEqual([]);
  });

  it("requires storage once free days are blown and there is no pickup", () => {
    const input = completeContainerised();
    input.pickupOrderDate = null;
    input.slots = input.slots.filter((slot) => slot !== "pickup_order");
    expect(storageClockDue(input)).toBe(true);
    const keys = missingItems(input).map((row) => row.key);
    expect(keys).toContain("charge_storage");
    expect(keys).toContain("pickup");
  });

  it("treats a waiver with a reason as done", () => {
    const input = completeContainerised();
    input.slots = input.slots.filter((slot) => slot !== "coc");
    expect(missingItems(input).map((row) => row.key)).toContain("coc");
    input.waivers.push({ itemKey: "coc", reason: "CoC not required for this commodity" });
    expect(missingItems(input).map((row) => row.key)).not.toContain("coc");
  });

  it("skips empty return and guarantees for loose cargo", () => {
    const input = empty("LOOSE");
    input.looseLines = [{ packageType: "Coils", pieces: 40, weightKg: 80_000, deliveredPieces: 10 }];
    const keys = missingItems(input).map((row) => row.key);
    expect(keys).not.toContain("guarantee_lodge");
    expect(keys).not.toContain("empty_return");
    expect(keys).not.toContain("guarantee_refund");
    expect(keys).not.toContain("containers_listed");
    expect(keys).toContain("loose_delivered");
    expect(keys).not.toContain("loose_lines");
  });

  it("requires both containers and loose lines on a mixed file", () => {
    const keys = missingItems(empty("MIXED")).map((row) => row.key);
    expect(keys).toContain("containers_listed");
    expect(keys).toContain("loose_lines");
    expect(keys).toContain("guarantee_lodge");
  });

  it("requires the outside-Nairobi charge when a leg is outside", () => {
    const input = completeContainerised();
    input.trips[0].outsideNairobi = true;
    input.trips[0].destination = "Kisumu";
    expect(missingItems(input).map((row) => row.key)).toContain("extra_transport");
    input.trips[0].extraRecorded = true;
    expect(missingItems(input).map((row) => row.key)).not.toContain("extra_transport");
  });

  it("drops an override when a new gap appears", () => {
    const input = completeContainerised();
    input.slots = input.slots.filter((slot) => slot !== "gate_pass");
    const missing = missingItems(input);
    expect(missing.map((row) => row.key)).toEqual(["gate_pass"]);
    expect(readyDecision(missing, { active: true, snapshot: ["gate_pass"] }).ready).toBe(true);
    input.slots = input.slots.filter((slot) => slot !== "bl_copy");
    const later = missingItems(input);
    expect(overrideStillCovers(["gate_pass"], later.map((row) => row.key))).toBe(false);
    expect(readyDecision(later, { active: true, snapshot: ["gate_pass"] }).ready).toBe(false);
  });

  it("shows each role only the gaps in their modules", () => {
    const missing = missingItems(empty("CONTAINERISED"));
    const transport = visibleMissing(missing, makePrincipal(["TRANSPORT"]));
    expect(transport.length).toBeGreaterThan(0);
    expect(transport.every((row) => ["TRANSPORT", "PORT", "GUARANTEES", "DOCUMENTS"].includes(row.module))).toBe(true);
    expect(transport.some((row) => row.module === "ACCOUNTS")).toBe(false);
    const owner = visibleMissing(missing, makePrincipal(["OWNER"]));
    expect(owner.length).toBe(missing.length);
  });
});

describe("ready actions", () => {
  const accountant = makePrincipal(["ACCOUNTANT"]);
  const owner = makePrincipal(["OWNER"]);
  const transport = makePrincipal(["TRANSPORT"]);

  it("blocks ready while items are missing and refuses a non-owner override", () => {
    expect(assertReadyAction({ user: accountant, missingKeys: ["pod"], action: "ready" }).ok).toBe(false);
    const override = assertReadyAction({ user: accountant, missingKeys: ["pod"], action: "override-ready", reason: "owner is away today" });
    expect(override.ok).toBe(false);
    if (!override.ok) expect(override.status).toBe(403);
  });

  it("lets the owner override only with a reason", () => {
    const missing = assertReadyAction({ user: owner, missingKeys: ["pod"], action: "override-close", reason: "short" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(400);
    expect(assertReadyAction({ user: owner, missingKeys: ["pod"], action: "override-close", reason: "Client collected without POD; photo follows." }).ok).toBe(true);
  });

  it("lets accounts mark ready only when nothing is missing, and only the owner can close", () => {
    expect(assertReadyAction({ user: accountant, missingKeys: [], action: "ready" }).ok).toBe(true);
    const close = assertReadyAction({ user: accountant, missingKeys: [], action: "close" });
    expect(close.ok).toBe(false);
    if (!close.ok) expect(close.status).toBe(403);
    expect(assertReadyAction({ user: owner, missingKeys: [], action: "close" }).ok).toBe(true);
    expect(assertReadyAction({ user: transport, missingKeys: [], action: "ready" }).ok).toBe(false);
  });
});
