import { addDays } from "./dates";
import type { ModuleKey, Principal } from "./permissions";
import { can, canOverrideReady } from "./permissions";

export type CargoType = "CONTAINERISED" | "LOOSE" | "MIXED";

export type ChargeSnapshot = {
  kind: string;
  amount: number | null;
  status: string;
  invoiceAttached: boolean;
  paymentAttached: boolean;
};

export type ReadyInput = {
  cargoType: CargoType;
  clientKraPin: string | null;
  eta: string | null;
  goodsDescription: string | null;
  allocatedToId: string | null;
  cfsOrPort: string | null;
  arrivalDate: string | null;
  pickupOrderDate: string | null;
  doDate: string | null;
  freeDays: number;
  customsValue: number | null;
  dutyRate: number | null;
  containers: { number: string; size: string; type: string; dischargeDate: string | null }[];
  looseLines: { packageType: string; pieces: number; weightKg: number; deliveredPieces: number }[];
  customs: {
    idfNumber: string | null;
    entryNumber: string | null;
    entryDate: string | null;
    releaseDate: string | null;
  };
  holdsOpen: number;
  trips: {
    destination: string | null;
    outsideNairobi: boolean;
    carrier: string | null;
    loadingDate: string | null;
    deliveryDate: string | null;
    pod: boolean;
    extraRecorded: boolean;
    extraWaived: boolean;
  }[];
  charges: ChargeSnapshot[];
  slots: string[];
  guarantees: {
    depot: string | null;
    expiryDate: string | null;
    letterAttached: boolean;
    dropStatus: string;
    dropDate: string | null;
    eirAttached: boolean;
    refundStatus: string;
  }[];
  flags: {
    depositRequested: boolean;
    depositReceived: boolean;
    invoiceIssued: boolean;
    balanceReceived: boolean;
    profitReviewed: boolean;
    facilitationReleaseOk: boolean;
    facilitationLoadingOk: boolean;
    facilitationDecided: boolean;
    onStatement: boolean;
    remarshallingIncurred: boolean;
    escortRequired: boolean;
  };
  waivers: { itemKey: string; reason: string }[];
  now: string;
};

export type ReadySettings = {
  paidRequiresProof: boolean;
};

export const defaultReadySettings: ReadySettings = { paidRequiresProof: true };

export type MissingItem = {
  key: string;
  stage: string;
  stageLabel: string;
  label: string;
  module: ModuleKey;
  anchor: string;
};

const STAGES = {
  s1: ["1", "Documents received"],
  s2: ["2", "Pre-arrival"],
  s3: ["3", "Arrival / discharge"],
  s4: ["4", "Entry and release"],
  s5: ["5", "DO and pickup"],
  s6: ["6", "Loading and transport"],
  s7: ["7", "Empty return"],
  s8: ["8", "Invoicing"],
} as const;

function item(
  key: string,
  stage: readonly [string, string],
  label: string,
  module: ModuleKey,
  anchor = key,
): MissingItem {
  return { key, stage: stage[0], stageLabel: stage[1], label, module, anchor };
}

function hasSlot(input: ReadyInput, slot: string): boolean {
  return input.slots.includes(slot);
}

function chargeOf(input: ReadyInput, kind: string): ChargeSnapshot | undefined {
  return input.charges.find((charge) => charge.kind === kind);
}

export function storageClockDue(input: ReadyInput): boolean {
  const dates: string[] = [];
  if (input.cargoType !== "CONTAINERISED" && input.arrivalDate) dates.push(input.arrivalDate);
  if (input.cargoType !== "LOOSE") {
    for (const container of input.containers) {
      if (container.dischargeDate) dates.push(container.dischargeDate);
    }
  }
  if (dates.length === 0) return false;
  const earliest = [...dates].sort()[0];
  const end = addDays(earliest, input.freeDays);
  if (input.pickupOrderDate && input.pickupOrderDate <= end) return false;
  return input.now > end;
}

export function missingItems(input: ReadyInput, settings: ReadySettings = defaultReadySettings): MissingItem[] {
  const items: MissingItem[] = [];
  const waived = new Set(input.waivers.filter((waiver) => waiver.reason.trim()).map((waiver) => waiver.itemKey));
  const add = (entry: MissingItem) => {
    if (!waived.has(entry.key)) items.push(entry);
  };
  const boxes = input.cargoType !== "LOOSE";
  const loose = input.cargoType !== "CONTAINERISED";

  const doc = (key: string, slot: string, label: string) => {
    if (!hasSlot(input, slot)) add(item(key, STAGES.s1, label, "DOCUMENTS", slot));
  };
  doc("bl_copy", "bl_copy", "Original BL or telex release is not attached");
  doc("commercial_invoice", "commercial_invoice", "Commercial invoice is not attached");
  doc("packing_list", "packing_list", "Packing list is not attached");
  doc("client_instruction", "client_instruction", "Client instruction is not attached");

  if (!input.clientKraPin) add(item("client_kra_pin", STAGES.s1, "Client KRA PIN is not on file", "CLEARING"));
  if (!input.eta) add(item("eta", STAGES.s1, "ETA is not recorded", "CLEARING", "eta"));
  if (!input.goodsDescription?.trim()) add(item("goods", STAGES.s1, "Goods description is empty", "CLEARING"));
  if (!input.allocatedToId) add(item("allocated", STAGES.s1, "File is not allocated to a staff member", "CLEARING"));

  if (boxes) {
    const listed = input.containers.filter((container) => container.number && container.size && container.type);
    if (listed.length === 0) {
      add(item("containers_listed", STAGES.s1, "Containers are not listed (number, size, type)", "CLEARING", "containers"));
    }
    if (input.containers.some((container) => !container.dischargeDate)) {
      add(item("discharge", STAGES.s3, "Discharge date is missing on a container", "PORT", "containers"));
    }
  }
  if (loose) {
    const ok = input.looseLines.some((line) => line.packageType && line.pieces > 0 && line.weightKg > 0);
    if (!ok) add(item("loose_lines", STAGES.s1, "Loose cargo lines need package type, pieces and weight", "CLEARING", "loose"));
    const remaining = input.looseLines.some((line) => line.deliveredPieces < line.pieces);
    if (input.looseLines.length > 0 && remaining) {
      add(item("loose_delivered", STAGES.s6, "Loose cargo still has a remaining quantity", "TRANSPORT", "loose"));
    }
  }

  if (!input.customs.idfNumber) add(item("idf", STAGES.s2, "IDF number is not recorded", "CLEARING", "idf"));
  else if (!hasSlot(input, "idf")) add(item("idf", STAGES.s2, "IDF document is not attached", "CLEARING", "idf"));
  if (!hasSlot(input, "coc")) add(item("coc", STAGES.s2, "KEBS / PVoC certificate is not attached", "CLEARING", "coc"));

  if (!input.arrivalDate) add(item("arrival", STAGES.s3, "Actual arrival date is not recorded", "PORT", "arrival"));
  if (!input.cfsOrPort) add(item("location", STAGES.s3, "CFS or port location is not recorded", "PORT"));

  if (!input.customs.entryNumber) add(item("entry", STAGES.s4, "Entry number is not recorded", "CLEARING", "entry"));
  else if (!hasSlot(input, "entry")) add(item("entry", STAGES.s4, "Entry document is not attached", "CLEARING", "entry"));
  if (!input.customs.entryDate) add(item("entry_date", STAGES.s4, "Entry registration date is not recorded", "CLEARING", "entry"));
  if (!input.customs.releaseDate) add(item("release", STAGES.s4, "Release date is not recorded", "CLEARING", "release"));
  else if (!hasSlot(input, "release_order")) add(item("release", STAGES.s4, "Release order is not attached", "CLEARING", "release"));
  if (input.holdsOpen > 0) add(item("holds", STAGES.s4, "A customs hold is still open", "CLEARING", "holds"));

  if (input.customsValue == null || input.dutyRate == null) {
    add(item("duty_estimate", STAGES.s2, "Duty estimate is not complete (customs value and duty rate)", "ACCOUNTS", "duty"));
  }
  requireCharge(add, input, settings, "IDF_FEE", STAGES.s2, "IDF fee", { invoice: true });
  requireCharge(add, input, settings, "IMPORT_DUTY", STAGES.s4, "Import duty", { invoice: true, paid: true });
  requireCharge(add, input, settings, "EXCISE", STAGES.s4, "Excise", { invoice: true, allowZero: true });
  requireCharge(add, input, settings, "CUSTOMS_VAT", STAGES.s4, "Customs VAT", { invoice: true });
  requireCharge(add, input, settings, "RDL", STAGES.s4, "RDL", { invoice: true });
  requireCharge(add, input, settings, "VERIFICATION", STAGES.s4, "Verification / scanning charge", { invoice: true });
  requireCharge(add, input, settings, "CFS_HANDLING", STAGES.s4, "KPA / CFS handling", { invoice: true, paid: true });
  if (storageClockDue(input)) {
    requireCharge(add, input, settings, "STORAGE", STAGES.s4, "Storage (free days exceeded)", { invoice: true });
  }
  if (input.flags.remarshallingIncurred) {
    requireCharge(add, input, settings, "REMARSHALLING", STAGES.s4, "Remarshalling", { invoice: true });
  }
  if (!input.flags.depositRequested) add(item("deposit_requested", STAGES.s2, "Client deposit has not been requested", "ACCOUNTS", "money"));
  if (!input.flags.depositReceived) add(item("deposit_received", STAGES.s2, "Client deposit has not been received", "ACCOUNTS", "money"));
  if (!input.flags.facilitationReleaseOk) {
    add(item("facilitation_release", STAGES.s4, "Facilitation at release is not confirmed", "ACCOUNTS", "facilitation"));
  }

  requireCharge(add, input, settings, "SHIPPING_LOCAL", STAGES.s5, "Shipping line local charges", { invoice: true, paid: true });
  requireCharge(add, input, settings, "DO_FEE", STAGES.s5, "DO fee", { invoice: true });
  if (!input.doDate) add(item("do_date", STAGES.s5, "DO date is not recorded", "CLEARING", "do"));
  else if (!hasSlot(input, "delivery_order")) add(item("do_date", STAGES.s5, "Delivery order is not attached", "CLEARING", "do"));
  if (!input.pickupOrderDate) add(item("pickup", STAGES.s5, "Pickup order date is not recorded", "PORT", "pickup"));
  else if (!hasSlot(input, "pickup_order")) add(item("pickup", STAGES.s5, "Pickup order is not attached", "PORT", "pickup"));
  if (!hasSlot(input, "gate_pass")) add(item("gate_pass", STAGES.s5, "Gate pass is not attached", "PORT", "gate"));

  if (input.trips.length === 0) {
    add(item("load_plan", STAGES.s6, "Load plan is missing (truck or transporter, and destination)", "TRANSPORT", "transport"));
  } else {
    if (input.trips.some((trip) => !trip.destination || !trip.carrier)) {
      add(item("load_plan", STAGES.s6, "A delivery leg has no destination or truck / transporter", "TRANSPORT", "transport"));
    }
    if (input.trips.some((trip) => !trip.loadingDate)) {
      add(item("loading_date", STAGES.s6, "Loading date is missing on a delivery leg", "TRANSPORT", "transport"));
    }
    if (input.trips.some((trip) => !trip.deliveryDate)) {
      add(item("delivery_date", STAGES.s6, "Delivery date is missing on a delivery leg", "TRANSPORT", "transport"));
    }
    if (input.trips.some((trip) => !trip.pod)) {
      add(item("pod", STAGES.s6, "Proof of delivery is missing on a delivery leg", "TRANSPORT", "transport"));
    }
    if (input.trips.some((trip) => trip.outsideNairobi && !trip.extraRecorded && !trip.extraWaived)) {
      add(item("extra_transport", STAGES.s6, "Outside Nairobi extra charge (with proof) is missing", "TRANSPORT", "transport"));
    }
  }
  requireCharge(add, input, settings, "TRANSPORT", STAGES.s6, "Transport charge", { invoice: true });
  requireCharge(add, input, settings, "FUEL", STAGES.s6, "Fuel", { invoice: false });
  requireCharge(add, input, settings, "DRIVER_ALLOWANCE", STAGES.s6, "Driver allowance", { invoice: false });
  requireCharge(add, input, settings, "TOLLS", STAGES.s6, "Tolls / weighbridge", { invoice: false });
  requireCharge(add, input, settings, "OFFLOADING", STAGES.s6, "Offloading", { invoice: false });
  if (input.flags.escortRequired) requireCharge(add, input, settings, "ESCORT", STAGES.s6, "Escort", { invoice: false });
  if (boxes && !hasSlot(input, "eir_full")) {
    add(item("eir_full", STAGES.s6, "Gate-out EIR is not attached", "TRANSPORT", "transport"));
  }
  if (!input.flags.facilitationLoadingOk) {
    add(item("facilitation_loading", STAGES.s6, "Facilitation at loading is not confirmed", "ACCOUNTS", "facilitation"));
  }

  if (boxes) {
    const noBoxes = input.containers.length === 0;
    if (
      noBoxes ||
      input.guarantees.length < input.containers.length ||
      input.guarantees.some((guarantee) => !guarantee.depot || !guarantee.expiryDate || !guarantee.letterAttached)
    ) {
      add(item("guarantee_lodge", STAGES.s7, "Guarantee depot, expiry or letter is missing", "GUARANTEES", "guarantees"));
    }
    if (
      noBoxes ||
      input.guarantees.length < input.containers.length ||
      input.guarantees.some((guarantee) => guarantee.dropStatus !== "CONFIRMED" || !guarantee.dropDate || !guarantee.eirAttached)
    ) {
      add(item("empty_return", STAGES.s7, "Empty container is not confirmed returned with an EIR", "GUARANTEES", "guarantees"));
    }
    if (noBoxes || input.guarantees.length < input.containers.length || input.guarantees.some((guarantee) => guarantee.refundStatus !== "RECEIVED")) {
      add(item("guarantee_refund", STAGES.s7, "Guarantee refund is not received", "ACCOUNTS", "guarantees"));
    }
  }

  requireCharge(add, input, settings, "AGENCY", STAGES.s8, "Agency fee", { invoice: true });
  if (!input.flags.invoiceIssued) add(item("invoice_issued", STAGES.s8, "Client invoice has not been issued", "ACCOUNTS", "money"));
  if (!input.flags.balanceReceived) add(item("balance_received", STAGES.s8, "Client balance is not received", "ACCOUNTS", "money"));
  if (!input.flags.profitReviewed) add(item("profit_reviewed", STAGES.s8, "Profit for this BL has not been reviewed", "ACCOUNTS", "money"));
  if (!input.flags.facilitationDecided) {
    add(item("facilitation_decision", STAGES.s8, "Facilitation is not marked billed or absorbed", "ACCOUNTS", "facilitation"));
  }
  if (!input.flags.onStatement) add(item("on_statement", STAGES.s8, "BL is not on a client statement", "ACCOUNTS", "money"));

  return items;
}

function requireCharge(
  add: (entry: MissingItem) => void,
  input: ReadyInput,
  settings: ReadySettings,
  kind: string,
  stage: readonly [string, string],
  label: string,
  opts: { invoice: boolean; paid?: boolean; allowZero?: boolean },
) {
  const charge = chargeOf(input, kind);
  const key = `charge_${kind.toLowerCase()}`;
  if (!charge || charge.status === "UNPRICED" || charge.status === "TO_CONFIRM" || charge.amount == null) {
    add(item(key, stage, `${label} is not priced`, "ACCOUNTS", "charges"));
    return;
  }
  if (charge.status === "NOT_APPLICABLE") return;
  const amount = charge.amount;
  if (opts.invoice && amount > 0 && !charge.invoiceAttached) {
    add(item(key, stage, `${label} document is not attached`, "ACCOUNTS", "charges"));
    return;
  }
  if (opts.paid && amount > 0 && charge.status !== "PAID" && charge.status !== "BILLED_SEPARATELY") {
    add(item(key, stage, `${label} is not marked paid`, "ACCOUNTS", "charges"));
    return;
  }
  if (
    opts.paid &&
    amount > 0 &&
    settings.paidRequiresProof &&
    (charge.status === "PAID" || charge.status === "BILLED_SEPARATELY") &&
    !charge.paymentAttached
  ) {
    add(item(key, stage, `${label} is paid but has no payment proof`, "ACCOUNTS", "charges"));
  }
  if (!opts.allowZero && amount === 0 && charge.status !== "NOT_APPLICABLE") {
    add(item(key, stage, `${label} amount is zero`, "ACCOUNTS", "charges"));
  }
}

export function visibleMissing(items: MissingItem[], user: Principal): MissingItem[] {
  if (user.roleKeys.includes("OWNER")) return items;
  return items.filter((entry) => can(user, entry.module, "view"));
}

export function overrideStillCovers(snapshot: string[] | null | undefined, currentKeys: string[]): boolean {
  if (!snapshot) return false;
  return currentKeys.every((key) => snapshot.includes(key));
}

export function readyDecision(
  missing: MissingItem[],
  override: { active: boolean; snapshot: string[] | null } | null,
): { ready: boolean; viaOverride: boolean } {
  if (missing.length === 0) return { ready: true, viaOverride: false };
  const viaOverride = !!override?.active && overrideStillCovers(override.snapshot, missing.map((entry) => entry.key));
  return { ready: viaOverride, viaOverride };
}

export function assertReadyAction(opts: {
  user: Principal;
  missingKeys: string[];
  action: "ready" | "close" | "override-ready" | "override-close";
  reason?: string;
}): { ok: true } | { ok: false; status: number; error: string } {
  const owner = canOverrideReady(opts.user);
  const open = opts.missingKeys.length > 0;
  if (opts.action === "override-ready" || opts.action === "override-close") {
    if (!owner) return { ok: false, status: 403, error: "Only the Owner can override the ready gate" };
    if (!opts.reason || opts.reason.trim().length < 8) {
      return { ok: false, status: 400, error: "Override needs a reason (at least 8 characters)" };
    }
    return { ok: true };
  }
  if (open) return { ok: false, status: 409, error: "Missing items must be zero before this file can be marked" };
  if (opts.action === "close" && !owner) return { ok: false, status: 403, error: "Only the Owner can close a file" };
  if (opts.action === "ready" && !owner && !can(opts.user, "ACCOUNTS", "edit")) {
    return { ok: false, status: 403, error: "You cannot mark this file ready" };
  }
  return { ok: true };
}
