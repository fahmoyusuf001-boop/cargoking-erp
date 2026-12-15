import { asDate, formatDisplayDate, formatNairobiDateTime, nairobiToday } from "@/lib/dates";
import { depositBanner } from "@/lib/deposits";
import { showsOnDelivery, updatesStage, type UpdatesListTab } from "@/lib/office";

export type SearchModule = "delivery" | "updates" | "transport" | "empty" | "accounts" | "customs" | "deposits" | "global";

export type DoSearchTab = "fresh" | "approval" | "approved" | "status" | "telex" | "issued" | "rejected";

export type SearchNotice = {
  tone: "found" | "missing";
  text: string;
  href?: string;
  hrefLabel?: string;
  pinId?: string;
  tab?: string;
  depositView?: "pending" | "refunded";
};

export type ShipmentFacts = {
  id: string;
  blNumber: string;
  client: string;
  vessel: string;
  recordedOn: string | null;
  eta: string | null;
  arrivalDate: string | null;
  dischargeDate: string | null;
  gateInDate: string | null;
  closedAt: string | null;
  containerNumbers: string[];
  inDelivery: boolean;
  issued: boolean;
  issuedAt: Date | string | null;
  paid: boolean;
  paidAt: Date | string | null;
  telexNo: boolean;
  telexNoAt: Date | string | null;
  awaitingAccounts: boolean;
  requestedAt: Date | string | null;
  awaitingPay: boolean;
  approvedAt: Date | string | null;
  rejected: boolean;
  rejectedAt: Date | string | null;
  hasTrip: boolean;
  inEmpty: boolean;
  updatesTab: UpdatesListTab;
  depositState?: "none" | "pending" | "refunded";
  depositSince?: string | null;
  depositRefundedOn?: string | null;
};

export function compactCode(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function codeMatches(stored: string, query: string): boolean {
  const needle = compactCode(query);
  if (!needle) return false;
  return compactCode(stored).includes(needle);
}

export function searchAction(path: string, home: string): string {
  if (path.startsWith("/delivery")) return "/delivery";
  if (path.startsWith("/updates")) return "/updates";
  if (path.startsWith("/transport")) return "/transport";
  if (path.startsWith("/empty")) return "/empty";
  if (path.startsWith("/accounting")) return "/accounting";
  if (path.startsWith("/customs/previous-values")) return "/customs/previous-values";
  if (path.startsWith("/customs")) return "/customs";
  if (path.startsWith("/search")) return "/search";
  return home;
}

export function stageStamp(value: Date | string | null | undefined): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDisplayDate(value);
  const date = asDate(value);
  if (!date) return "";
  const iso = date.toISOString();
  if (iso.endsWith("T12:00:00.000Z") || iso.endsWith("T00:00:00.000Z")) return formatDisplayDate(iso);
  return formatNairobiDateTime(date);
}

function withWhen(label: string, verb: string, at: Date | string | null | undefined): string {
  const when = stageStamp(at);
  return when ? `${label}, ${verb} ${when}` : label;
}

export function deliveryTab(file: ShipmentFacts): { tab: DoSearchTab; text: string } | null {
  if (file.issued) return { tab: "issued", text: `${file.blNumber} is in ${withWhen("D.O Issued", "issued", file.issuedAt)}` };
  if (!file.inDelivery && !file.paid && !file.awaitingAccounts && !file.awaitingPay && !file.rejected) return null;
  if (file.telexNo && file.paid) return { tab: "telex", text: `${file.blNumber} is in ${withWhen("Telex pending", "marked No", file.telexNoAt)}` };
  if (file.paid) return { tab: "status", text: `${file.blNumber} is in ${withWhen("D.O Status", "paid", file.paidAt)}` };
  if (file.awaitingPay) return { tab: "approved", text: `${file.blNumber} is in ${withWhen("Approved Payments", "approved", file.approvedAt)}` };
  if (file.awaitingAccounts) return { tab: "approval", text: `${file.blNumber} is in ${withWhen("Pending Approval", "requested", file.requestedAt)}` };
  if (file.rejected) return { tab: "rejected", text: `${file.blNumber} is in ${withWhen("Rejected", "rejected", file.rejectedAt)}` };
  if (file.inDelivery) return { tab: "fresh", text: `${file.blNumber} is in ${withWhen("Fresh Files", "discharged", file.dischargeDate || file.gateInDate)}` };
  return null;
}

export function deliveryAbsence(file: ShipmentFacts | null, today = nairobiToday()): string {
  if (!file) return "Shipment not recorded by Updates Team. Kindly reach out to them.";
  if (file.issued) {
    const when = stageStamp(file.issuedAt);
    return when ? `D.O issued on ${when}` : "D.O issued";
  }
  if (file.dischargeDate || file.gateInDate) {
    const when = stageStamp(file.dischargeDate || file.gateInDate);
    return when ? `Discharged on ${when} but not in Fresh Files - contact admin.` : "Discharged but not in Fresh Files - contact admin.";
  }
  const eta = (file.eta || "").slice(0, 10);
  const arrival = (file.arrivalDate || "").slice(0, 10);
  const arrived = Boolean(arrival && arrival <= today) || Boolean(eta && eta <= today);
  if (arrived) return "Vessel arrived - containers not yet discharged for this BL.";
  const recorded = stageStamp(file.recordedOn);
  const recordedBit = recorded ? `Recorded by Updates on ${recorded}` : "Recorded by Updates";
  const detail = [file.vessel.trim() ? `Vessel ${file.vessel.trim()}` : "", stageStamp(file.eta) ? `ETA ${stageStamp(file.eta)}` : ""].filter(Boolean).join(", ");
  return detail ? `${recordedBit}. ${detail} - not yet arrived.` : `${recordedBit}.`;
}

const UPDATE_LABEL: Record<UpdatesListTab, string> = {
  all: "All files",
  vessel: "Awaiting Vessel",
  discharge: "Awaiting Discharge",
  gate: "Discharged/Gate In",
  registered: "Entry Registered",
};

export function moduleNotice(module: SearchModule, file: ShipmentFacts | null, canOpen: { delivery: boolean; updates: boolean; transport: boolean; empty: boolean; accounts: boolean }): SearchNotice {
  if (!file) return { tone: "missing", text: deliveryAbsence(null) };
  const delivery = deliveryTab(file);
  const updatesHref = canOpen.updates ? `/updates/${file.id}` : undefined;
  const deliveryHref = canOpen.delivery ? (delivery ? `/delivery?tab=${delivery.tab}&find=${encodeURIComponent(file.blNumber)}` : `/delivery/${file.id}`) : undefined;

  if (module === "delivery") {
    if (delivery) return { tone: "found", text: delivery.text, pinId: file.id, tab: delivery.tab };
    const text = deliveryAbsence(file);
    return { tone: "missing", text, href: file.issued ? undefined : updatesHref, hrefLabel: updatesHref ? "Open in Updates" : undefined };
  }

  if (module === "updates") {
    const label = UPDATE_LABEL[file.updatesTab];
    const next = file.updatesTab === "gate" || file.updatesTab === "registered";
    return {
      tone: "found",
      text: `${file.blNumber} is in ${label}.`,
      pinId: file.id,
      tab: file.updatesTab,
      href: next && canOpen.delivery ? `/delivery/${file.id}` : updatesHref,
      hrefLabel: next && canOpen.delivery ? "Open in Delivery Order" : "Open the file",
    };
  }

  if (module === "transport") {
    if (file.hasTrip) return { tone: "found", text: `${file.blNumber} has a trip record.`, pinId: file.id, href: `/transport/month?bl=${encodeURIComponent(file.blNumber)}`, hrefLabel: "Trip record" };
    return { tone: "missing", text: pipelineText(file), href: deliveryHref || updatesHref, hrefLabel: deliveryHref ? "Open in Delivery Order" : updatesHref ? "Open in Updates" : undefined };
  }

  if (module === "empty") {
    if (file.inEmpty) return { tone: "found", text: `${file.blNumber} is in Empty Return.`, pinId: file.id, href: `/empty/${file.id}`, hrefLabel: "Open empty return" };
    return { tone: "missing", text: pipelineText(file), href: deliveryHref || updatesHref, hrefLabel: deliveryHref ? "Open in Delivery Order" : updatesHref ? "Open in Updates" : undefined };
  }

  if (module === "deposits") {
    const state = file.depositState || "none";
    if (state === "pending" || state === "refunded") {
      return { tone: "found", text: depositBanner(state, file.depositSince, file.depositRefundedOn), pinId: file.id, tab: "deposits", depositView: state === "refunded" ? "refunded" : "pending" };
    }
    const href = delivery && canOpen.delivery ? deliveryHref : updatesHref;
    return { tone: "missing", text: pipelineText(file), href, hrefLabel: href ? "Open the file" : undefined };
  }

  if (module === "accounts") {
    if (file.awaitingAccounts) return { tone: "found", text: `${file.blNumber} is in ${withWhen("Pending Approval", "requested", file.requestedAt)}`, pinId: file.id, tab: "approval", href: `/accounting?tab=approval&find=${encodeURIComponent(file.blNumber)}`, hrefLabel: "Open the approval" };
    if (file.awaitingPay || file.paid) return { tone: "found", text: `${file.blNumber} is in ${withWhen("Approved for Payment", "approved", file.approvedAt || file.paidAt)}`, pinId: file.id, href: `/accounting/shipping-due?find=${encodeURIComponent(file.blNumber)}`, hrefLabel: "Open shipping charges due" };
    return { tone: "missing", text: pipelineText(file), href: deliveryHref || updatesHref, hrefLabel: deliveryHref ? "Open in Delivery Order" : updatesHref ? "Open in Updates" : undefined };
  }

  const where = delivery ? delivery.text : `${file.blNumber} is in ${UPDATE_LABEL[file.updatesTab]}.`;
  const href = delivery && canOpen.delivery ? deliveryHref : updatesHref;
  return { tone: file ? "found" : "missing", text: where, href, hrefLabel: href ? "Open" : undefined, pinId: file.id };
}

function pipelineText(file: ShipmentFacts): string {
  const delivery = deliveryTab(file);
  if (delivery) return delivery.text;
  return `${file.blNumber} is in ${UPDATE_LABEL[file.updatesTab]}.`;
}

export function updatesFacts(input: {
  entryNumber?: string | null;
  eta?: string | null;
  dischargeDate?: string | null;
  gateInDate?: string | null;
  today: string;
}): UpdatesListTab {
  return updatesStage(input);
}

export function inDeliveryFiles(input: { gateInDate?: string | null; dischargeDate?: string | null; containerGateIn?: string | null; containerDischarge?: string | null }): boolean {
  return showsOnDelivery({
    gateInDate: input.gateInDate || input.containerGateIn,
    dischargeDate: input.dischargeDate || input.containerDischarge,
    containerGateIn: input.containerGateIn,
  });
}
