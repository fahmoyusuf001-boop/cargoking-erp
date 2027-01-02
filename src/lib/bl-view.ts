import type { DutyResult } from "./money";
import { can, canSeeBl, type ModuleKey, type Principal } from "./permissions";
import type { MissingItem } from "./ready-gate";
import { visibleMissing } from "./ready-gate";
import { slotMeta } from "./slots";
import { viewerUrgency, type Colour } from "./urgency";

export type PayWord = "pending" | "recorded" | "not_required";

export type FullBl = {
  id: string;
  blNumber: string;
  fileType: string;
  clientName: string;
  consigneeName: string;
  cargoType: "CONTAINERISED" | "LOOSE" | "MIXED";
  stage: string;
  stageLabel: string;
  vessel: string | null;
  voyage: string | null;
  vesselArrivedAt?: string | null;
  vesselArrivalSource?: string | null;
  vesselArrivalHold?: boolean;
  vesselArrivedByName?: string | null;
  shippingLine: string | null;
  cfsOrPort: string | null;
  goodsDescription: string | null;
  commodityGroup: string | null;
  hsCode: string | null;
  eta: string | null;
  etaMonth: string | null;
  arrivalDate: string | null;
  pickupOrderDate: string | null;
  doDate: string | null;
  freeDays: number;
  freeDaysEnd: string | null;
  freeDaysLeft: number | null;
  allocatedTo: string | null;
  allocatedToId: string | null;
  closed: boolean;
  ready: boolean;
  readyViaOverride: boolean;
  overrideReason: string | null;
  missing: MissingItem[];
  deadline: string | null;
  entryOverdue: boolean;
  guaranteeDaysLeft: number | null;
  invoiceOverdue: boolean;
  remarshallingRisk: boolean;
  containers: {
    id: string;
    number: string;
    size: string;
    type: string;
    transportType?: string;
    seal: string | null;
    weightKg: number | null;
    status: string;
    station: string | null;
    dischargeDate: string | null;
    dischargeEstimated?: boolean;
    location: string | null;
    dg: boolean;
    shortLanding: boolean;
    freeDaysEnd: string | null;
    daysLeft: number | null;
    guarantee: null | {
      depot: string | null;
      type: string | null;
      expiryDate: string | null;
      expiryVerified: boolean;
      dropStatus: string;
      dropDate: string | null;
      refundStatus: PayWord;
      amount: number | null;
      refundAmount: number | null;
      currency: string;
    };
  }[];
  looseLines: {
    id: string;
    packageType: string;
    pieces: number;
    deliveredPieces: number;
    remainingPieces: number;
    weightKg: number;
    deliveredTonnes: number;
    cbm: number | null;
    marks: string | null;
  }[];
  trips: {
    id: string;
    destination: string;
    outsideNairobi: boolean;
    deliverySite: string | null;
    status: string;
    loadingDate: string | null;
    deliveryDate: string | null;
    pod: boolean;
    truck: string | null;
    driver: string | null;
    outsideTransporter: string | null;
    pieces: number | null;
    tonnes: number | null;
    extraStatus: "not_required" | "recorded" | "missing" | "waived" | "rate_needed";
    extraAmount: number | null;
    costs: { kind: string; amount: number; currency: string }[];
  }[];
  customs: {
    idfNumber: string | null;
    idfDate: string | null;
    icmsRef: string | null;
    entryNumber: string | null;
    entryDate: string | null;
    releaseDate: string | null;
    kebsStatus: string | null;
    dutyPaymentRef: string | null;
    scanningBooked: boolean;
    scanningDone: boolean;
  };
  holds: { id: string; authority: string; reason: string; placedAt: string; clearedAt: string | null }[];
  charges: {
    id: string;
    kind: string;
    label: string;
    amount: number | null;
    currency: string;
    fxRate: number;
    status: string;
    chargeClass: string;
    paidAt: string | null;
    paymentRef: string | null;
  }[];
  duty: DutyResult | null;
  facilitation: {
    id: string;
    amount: number;
    currency: string;
    fxRate: number;
    paidAt: string;
    paidTo: string;
    paidBy: string;
    stage: string;
    reason: string;
    approvedBy: string | null;
    pendingApproval: boolean;
    billedToClient: boolean;
    billLabel: string | null;
  }[];
  invoices: { number: string; status: string; total: number; currency: string; dueAt: string | null; balance: number }[];
  deposits: { amount: number; currency: string; fxRate: number; receivedAt: string; method: string; reference: string }[];
  profit: { spent: number; billed: number; profit: number };
  clientBalance: number;
  paymentWords: { shipping: PayWord; port: PayWord; duty: PayWord };
  attachments: {
    id: string;
    slotKey: string;
    module: ModuleKey;
    financial: boolean;
    fileName: string;
    version: number;
    uploadedBy: string;
    uploadedAt: string;
    superseded: boolean;
  }[];
  slotFilled: Record<string, boolean>;
  notes: { id: string; body: string; by: string; at: string }[];
  etaChanges: { oldEta: string | null; newEta: string | null; by: string; at: string }[];
};

function urgencyFor(full: FullBl, user: Principal, missingCount: number): { colour: Colour; deadline: string | null } {
  const port = can(user, "PORT", "view") || can(user, "CLEARING", "view");
  const colour = viewerUrgency({
    missingCount,
    freeDaysLeft: port ? full.freeDaysLeft : null,
    entryOverdue: port ? full.entryOverdue : false,
    guaranteeDaysLeft: can(user, "GUARANTEES", "view") ? full.guaranteeDaysLeft : null,
    invoiceOverdue: can(user, "ACCOUNTS", "view") ? full.invoiceOverdue : false,
  }).colour;
  const deadline = colour === "red" ? full.deadline : null;
  return { colour, deadline };
}

export function projectBl(full: FullBl, user: Principal) {
  const accounts = can(user, "ACCOUNTS", "view");
  const clearing = can(user, "CLEARING", "view");
  const port = can(user, "PORT", "view");
  const transport = can(user, "TRANSPORT", "view");
  const guarantees = can(user, "GUARANTEES", "view");
  const documents = can(user, "DOCUMENTS", "view");
  const owner = user.roleKeys.includes("OWNER");
  const missingItems = visibleMissing(full.missing, user);
  const urgency = urgencyFor(full, user, missingItems.length);
  const sections = ["header"];
  if (clearing) sections.push("clearing");
  if (port) sections.push("port");
  if (transport) sections.push("transport");
  if (guarantees) sections.push("guarantees");
  if (accounts) sections.push("accounts", "facilitation");
  if (documents || clearing || transport || guarantees || port) sections.push("documents");

  const attachments = full.attachments.filter((attachment) => {
    if (attachment.financial) return accounts;
    return can(user, attachment.module, "view") || (documents && attachment.module === "DOCUMENTS");
  });

  return {
    id: full.id,
    blNumber: full.blNumber,
    fileType: full.fileType,
    clientName: full.clientName,
    consigneeName: full.consigneeName,
    cargoType: full.cargoType,
    stage: full.stage,
    stageLabel: full.stageLabel,
    vessel: full.vessel,
    voyage: full.voyage,
    vesselArrivedAt: full.vesselArrivedAt,
    vesselArrivalSource: full.vesselArrivalSource,
    vesselArrivalHold: full.vesselArrivalHold,
    vesselArrivedByName: full.vesselArrivedByName,
    shippingLine: full.shippingLine,
    cfsOrPort: port || clearing ? full.cfsOrPort : null,
    goodsDescription: full.goodsDescription,
    commodityGroup: full.commodityGroup,
    hsCode: clearing || accounts ? full.hsCode : null,
    eta: full.eta,
    etaMonth: full.etaMonth,
    arrivalDate: port || clearing ? full.arrivalDate : null,
    pickupOrderDate: port || transport ? full.pickupOrderDate : null,
    doDate: clearing ? full.doDate : null,
    freeDays: port || clearing ? full.freeDays : null,
    freeDaysEnd: port || clearing ? full.freeDaysEnd : null,
    freeDaysLeft: port || clearing ? full.freeDaysLeft : null,
    allocatedTo: full.allocatedTo,
    closed: full.closed,
    ready: owner || accounts ? full.ready : undefined,
    readyViaOverride: owner ? full.readyViaOverride : undefined,
    overrideReason: owner ? full.overrideReason : undefined,
    missingItems,
    missingCount: missingItems.length,
    urgency,
    remarshallingRisk: port || clearing ? full.remarshallingRisk : false,
    payment: full.paymentWords,
    containers: full.containers.map((container) => ({
      id: container.id,
      number: container.number,
      size: container.size,
      type: container.type,
      transportType: container.transportType,
      seal: container.seal,
      weightKg: container.weightKg,
      status: container.status,
      station: container.station,
      dischargeDate: port || clearing || transport ? container.dischargeDate : null,
      dischargeEstimated: port || clearing || transport ? Boolean(container.dischargeEstimated) : false,
      location: container.location,
      dg: container.dg,
      shortLanding: container.shortLanding,
      freeDaysEnd: port || clearing ? container.freeDaysEnd : null,
      daysLeft: port || clearing ? container.daysLeft : null,
      guarantee:
        guarantees && container.guarantee
          ? {
              depot: container.guarantee.depot,
              type: container.guarantee.type,
              expiryDate: container.guarantee.expiryDate,
              expiryVerified: container.guarantee.expiryVerified,
              dropStatus: container.guarantee.dropStatus,
              dropDate: container.guarantee.dropDate,
              refund: container.guarantee.refundStatus,
              ...(accounts
                ? {
                    amount: container.guarantee.amount,
                    refundAmount: container.guarantee.refundAmount,
                    currency: container.guarantee.currency,
                  }
                : {}),
            }
          : null,
    })),
    looseLines: transport || clearing || port ? full.looseLines : [],
    trips: transport
      ? full.trips.map((trip) => ({
          id: trip.id,
          destination: trip.destination,
          outsideNairobi: trip.outsideNairobi,
          deliverySite: trip.deliverySite,
          status: trip.status,
          loadingDate: trip.loadingDate,
          deliveryDate: trip.deliveryDate,
          pod: trip.pod,
          truck: trip.truck,
          driver: trip.driver,
          outsideTransporter: trip.outsideTransporter,
          pieces: trip.pieces,
          tonnes: trip.tonnes,
          extraStatus: trip.extraStatus,
          ...(accounts ? { extraAmount: trip.extraAmount, costs: trip.costs } : {}),
        }))
      : [],
    customs:
      clearing || accounts
        ? {
            ...full.customs,
            duty: accounts ? full.paymentWords.duty : full.paymentWords.duty,
          }
        : null,
    holds: clearing || accounts ? full.holds : [],
    documents: attachments,
    slotMeta: Object.fromEntries(
      Object.entries(full.slotFilled)
        .filter(([slot]) => {
          const meta = slotMeta(slot);
          if (meta.financial) return accounts;
          return can(user, meta.module, "view");
        })
        .map(([slot, filled]) => [slot, filled ? "on_file" : "missing"]),
    ),
    notes: full.notes,
    etaChanges: full.etaChanges,
    sections,
    ...(accounts
      ? {
          charges: full.charges,
          duty: full.duty,
          facilitation: full.facilitation,
          invoices: full.invoices,
          deposits: full.deposits,
          profit: full.profit,
          clientBalance: full.clientBalance,
        }
      : {}),
  };
}

export function projectBlSummary(full: FullBl, user: Principal) {
  const view = projectBl(full, user);
  return {
    id: full.id,
    blNumber: full.blNumber,
    clientName: full.clientName,
    consigneeName: full.consigneeName,
    cargoType: full.cargoType,
    stage: full.stage,
    stageLabel: full.stageLabel,
    eta: full.eta,
    etaMonth: full.etaMonth,
    entryNumber: can(user, "CLEARING", "view") || can(user, "ACCOUNTS", "view") ? full.customs.entryNumber : null,
    containerNumbers: full.containers.map((container) => container.number),
    containerQty: full.containers.map((container) => container.size),
    urgency: view.urgency,
    missingCount: view.missingCount,
    ready: view.ready,
    closed: full.closed,
    allocatedToId: full.allocatedToId,
    ...(can(user, "ACCOUNTS", "view") ? { profit: full.profit, invoiceOverdue: full.invoiceOverdue } : {}),
  };
}

export function canOpenBl(user: Principal | null): boolean {
  return canSeeBl(user);
}
